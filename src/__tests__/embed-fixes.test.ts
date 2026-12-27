/**
 * Three contract bugs found wrapping the embed for React/Vue/Svelte/Angular/RN (the crossly-<framework> repos):
 *
 *  - a `q` search never sent the proof-of-work a fresh search needs, so it failed on the live API (403);
 *  - `crossly:checkout` is cancelable, but the element navigated even after preventDefault();
 *  - an empty catalog never fired `crossly:loaded`, so a host waiting on it waited forever.
 */
import { createHash } from 'node:crypto';

import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let dom: JSDOM;

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://seller-site.example/shop',
    pretendToBeVisual: true,
  });
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('document', dom.window.document);
  vi.stubGlobal('HTMLElement', dom.window.HTMLElement);
  vi.stubGlobal('customElements', dom.window.customElements);
  vi.stubGlobal('CustomEvent', dom.window.CustomEvent);
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

function reply(status: number, data: unknown, headers: Record<string, string> = {}): Response {
  return {
    ok: status < 400,
    status,
    headers: { get: (h: string) => headers[h.toLowerCase()] ?? null },
    json: async () => (status < 400 ? { data } : { error: { code: 'forbidden', message: 'pow required' } }),
  } as unknown as Response;
}

const leadingZeroBits = (buf: Buffer): number => {
  let bits = 0;
  for (const b of buf) {
    if (b === 0) {
      bits += 8;
      continue;
    }
    return bits + Math.clz32(b) - 24;
  }
  return bits;
};

describe('a q search solves the proof-of-work', () => {
  it('on a pow-required 403, fetches a challenge, solves it and retries with the proof', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url: String(url), headers });
      if (String(url).includes('/search-challenge')) return reply(200, { challenge: 'chal.sig', difficulty: 6 });
      if (!headers['x-crossly-pow']) return reply(403, null, { 'x-crossly-pow-required': '1' });
      return reply(200, [{ id: 'l1', title: 'Jacket', price: 10, images: [], available: true }]);
    });

    await import('../index.js');
    const el = document.createElement('crossly-catalog');
    el.setAttribute('pk', 'crossly_pk_live_test');
    el.setAttribute('q', 'jacket');
    document.body.appendChild(el);
    await settle();

    expect(calls.map((c) => c.url.replace(/\?.*/, ''))).toEqual([
      'https://crossly.net/api/embed/v1/catalog',
      'https://crossly.net/api/embed/v1/search-challenge',
      'https://crossly.net/api/embed/v1/catalog',
    ]);
    const retry = calls[2]!.headers;
    expect(retry['x-crossly-pow']).toBe('chal.sig');
    // The server's own check (lib/embed-pow.ts): sha256("<challenge>:<nonce>") on node:crypto.
    const digest = createHash('sha256').update(`chal.sig:${retry['x-crossly-pow-nonce']}`).digest();
    expect(leadingZeroBits(digest)).toBeGreaterThanOrEqual(6);
  });
});

describe('elements already in the page when the script loads (WordPress, any server-rendered HTML)', () => {
  it('upgrade without an error, and load once', async () => {
    const fetched = vi.fn(async () => reply(200, []));
    vi.stubGlobal('fetch', fetched);
    const errors: unknown[] = [];
    dom.window.addEventListener('error', (e) => errors.push(e));
    document.body.innerHTML =
      '<crossly-catalog pk="crossly_pk_live_test" limit="3"></crossly-catalog>' +
      '<crossly-buy-button pk="crossly_pk_live_test" listing="l1" label="Buy"></crossly-buy-button>';
    // Defining the elements now upgrades the two above: attributes are reported before connectedCallback.
    await import('../index.js');
    await settle();
    expect(errors).toEqual([]);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(document.querySelector('crossly-buy-button')!.shadowRoot!.querySelector('button')!.textContent).toBe('Buy');
  });
});

describe('crossly:loaded', () => {
  it('fires for an empty catalog too', async () => {
    vi.stubGlobal('fetch', async () => reply(200, []));
    await import('../index.js');
    const el = document.createElement('crossly-catalog');
    el.setAttribute('pk', 'crossly_pk_live_test');
    const loaded = vi.fn();
    el.addEventListener('crossly:loaded', loaded);
    document.body.appendChild(el);
    await settle();
    expect(loaded).toHaveBeenCalledTimes(1);
    expect((loaded.mock.calls[0]![0] as CustomEvent).detail).toEqual({ listings: [] });
  });
});

describe('crossly:checkout', () => {
  async function clickBuy(cancel: boolean): Promise<ReturnType<typeof vi.fn>> {
    vi.stubGlobal('fetch', async () => reply(200, { checkoutUrl: 'https://crossly.net/checkout/abc', mode: 'hosted' }));
    const open = vi.fn();
    dom.window.open = open as unknown as typeof dom.window.open;
    await import('../index.js');
    const el = document.createElement('crossly-buy-button');
    el.setAttribute('pk', 'crossly_pk_live_test');
    el.setAttribute('listing', 'l1');
    // A new tab, so the navigation is observable as window.open (jsdom cannot spy location.assign).
    el.setAttribute('target', '_blank');
    if (cancel) el.addEventListener('crossly:checkout', (e) => e.preventDefault());
    document.body.appendChild(el);
    el.shadowRoot!.querySelector('button')!.click();
    await settle();
    return open;
  }

  it('navigates when the host lets it', async () => {
    expect(await clickBuy(false)).toHaveBeenCalledWith(
      'https://crossly.net/checkout/abc',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('does not navigate when the host calls preventDefault()', async () => {
    expect(await clickBuy(true)).not.toHaveBeenCalled();
  });
});
