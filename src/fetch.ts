/**
 * The embed's one way to call the Crossly api: the publishable key, no cookies, and the search proof-of-work retry.
 */
// Bundled in (esbuild for the npm build, Vite for /embed.js): the published package never imports the private core.
import { solveChallenge } from './vendor/core/pow.js';

/**
 * A solved search proof-of-work, as the headers to retry with, or null.
 *
 * A fresh text search (`q`) is gated by a hashcash (api lib/embed-pow.ts): the catalog answers 403 with
 * `x-crossly-pow-required` until the request carries one. The widget never sent one, so every `q` search failed on
 * the live API. ~2^18 hashes: a few hundred ms in a browser, once per search (paging a search does not re-solve).
 */
async function solveSearchPow(apiBase: string, key: string): Promise<Record<string, string> | null> {
  try {
    const res = await fetch(`${apiBase}/embed/v1/search-challenge`, {
      headers: { 'x-crossly-key': key },
      credentials: 'omit',
    });
    if (!res.ok) return null;
    const ch = ((await res.json()) as { data?: { challenge?: string; difficulty?: number } }).data;
    if (!ch?.challenge || typeof ch.difficulty !== 'number') return null;
    const solved = solveChallenge(ch.challenge, ch.difficulty);
    return solved ? { 'x-crossly-pow': ch.challenge, 'x-crossly-pow-nonce': solved.nonce } : null;
  } catch {
    // Anything wrong here: no proof, and the original 403 stands.
    return null;
  }
}

export async function embedFetch<T>(apiBase: string, path: string, key: string, init?: RequestInit): Promise<T> {
  const send = (extra: Record<string, string> = {}): Promise<Response> =>
    fetch(`${apiBase}/embed/v1${path}`, {
      ...init,
      headers: {
        'x-crossly-key': key,
        ...(init?.body ? { 'content-type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
        ...extra,
      },
      // No cookies, ever. This runs on somebody else's domain and has no
      // business carrying ambient credentials anywhere.
      credentials: 'omit',
    });

  let res = await send();
  if (res.status === 403 && res.headers.get('x-crossly-pow-required') === '1') {
    // Once: a second 403 is a real refusal, not a missing proof.
    const proof = await solveSearchPow(apiBase, key);
    if (proof) res = await send(proof);
  }

  const body = (await res.json().catch(() => null)) as { data?: T; error?: { code: string; message: string } } | null;

  if (!res.ok) {
    throw new Error(body?.error?.message ?? `Crossly embed request failed (${res.status})`);
  }
  return body?.data as T;
}
