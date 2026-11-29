/**
 * The Vault Shares share-price widget (`<crossly-share>`, round 13): it shows
 * the share price with its disclosure, labels the implied item value as
 * display only and never a mark, and escapes what it renders.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { JSDOM } from 'jsdom';

beforeEach(() => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://blog.example/post' });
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

const share = {
  seriesId: '0f8fad5b-d9cb-469f-a165-70867728950e', code: 'VS-00007', title: 'Charizard 1999 <PSA 10>', imageUrl: null, status: 'trading',
  lastPriceCents: 512, change24hBps: 240, impliedItemValueCents: 512_000, totalShares: 1_000, practice: false,
  disclosure: 'Vault Shares are securities offered through a registered broker-dealer.', href: 'https://crossly.net/trading/shares/0f8fad5b-d9cb-469f-a165-70867728950e',
};

describe('<crossly-share>', () => {
  it('renders the share price, the move, the disclosure and the implied value as display only', async () => {
    const { renderShareWidget } = await import('../index.js');
    const html = renderShareWidget(share);
    expect(html).toContain('$5.12');
    expect(html).toContain('+2.40%');
    expect(html).toContain('registered broker-dealer');
    expect(html).toContain('never a mark');
    expect(html).toContain('1,000 shares');
  });
  it('escapes catalogue text', async () => {
    const { renderShareWidget } = await import('../index.js');
    expect(renderShareWidget(share)).not.toContain('<PSA 10>');
    expect(renderShareWidget(share)).toContain('&lt;PSA 10&gt;');
  });
  it('marks a practice series and omits a missing implied value', async () => {
    const { renderShareWidget } = await import('../index.js');
    const html = renderShareWidget({ ...share, practice: true, impliedItemValueCents: null, change24hBps: null });
    expect(html).toContain('practice');
    expect(html).not.toContain('Implied item value');
  });
  it('registers the element once', async () => {
    const { defineCrosslyElements } = await import('../index.js');
    defineCrosslyElements();
    expect(customElements.get('crossly-share')).toBeTruthy();
  });
});
