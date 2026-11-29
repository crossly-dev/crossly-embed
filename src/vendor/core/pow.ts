// Copied from the Crossly monorepo (packages/core/src/pow.ts) by scripts/sync-public-mirrors.mjs. Do not edit here.
/**
 * The proof-of-work primitive. One implementation, every side of every
 * gate.
 *
 * ── FOUR PRINCIPALS, NO OTHER COMMON PACKAGE ─────────────────────────
 * The seller web app solves; the BUYER Expo app solves; the api's
 * catalog-search gate verifies; the api's AI-spend gate verifies. Those
 * four share nothing else, which is the textbook case for
 * `@crosslister/core` rather than the seller-domain `shared` — see that
 * package's index for the admission rules this satisfies.
 *
 * ── THE COUNTING IS THE WHOLE POINT ──────────────────────────────────
 * api/src/lib/proof-of-work.ts says it out loud: "a client implementation
 * that counts differently fails in a way that looks like a server bug".
 * The user sees the tab churn for ten seconds and then get rejected, and
 * every instinct points at the endpoint.
 *
 * So the counting lives here, once, and the suites cross-check it
 * against `node:crypto` — the exact module the server verifies with. If
 * they ever disagree, a test fails instead of a user.
 *
 * ── WHY A HAND-ROLLED SHA-256 ────────────────────────────────────────
 * `crypto.subtle.digest` is the obvious choice and it is the wrong one here.
 * It is async per call, and at the 24-bit ceiling the solver expects ~16.7
 * million hashes; sixteen million promises is not a hash rate, it is a garbage
 * collection benchmark. A synchronous implementation over a preallocated
 * buffer runs the same work in single-digit seconds inside a worker.
 *
 * This is not a general-purpose hash and should not be used as one — it is
 * deliberately specialised for short ASCII inputs and lives next to its only
 * consumer.
 */

/** Round constants — first 32 bits of the fractional parts of cbrt(primes). */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const H0 = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

/** Scratch, reused across calls. The solver runs this millions of times. */
const W = new Uint32Array(64);
const H = new Uint32Array(8);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * SHA-256 of a byte array, written into `out` (32 bytes).
 *
 * Only handles inputs short enough for a single or double block, which every
 * "challenge:nonce" string is by a wide margin.
 */
export function sha256Into(bytes: Uint8Array, out: Uint8Array): void {
  const len = bytes.length;
  const bitLen = len * 8;
  // One 0x80 byte, then zeros, then an 8-byte big-endian length.
  const blocks = Math.ceil((len + 9) / 64);
  const padded = new Uint8Array(blocks * 64);
  padded.set(bytes);
  padded[len] = 0x80;
  // Length as 64-bit BE. The high word is always 0 for inputs this size.
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 4, bitLen >>> 0, false);
  dv.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000), false);

  H.set(H0);

  for (let b = 0; b < blocks; b++) {
    const off = b * 64;
    for (let i = 0; i < 16; i++) {
      W[i] = dv.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const w15 = W[i - 15]!;
      const w2 = W[i - 2]!;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      W[i] = (W[i - 16]! + s0 + W[i - 7]! + s1) >>> 0;
    }

    let a = H[0]!, bb = H[1]!, c = H[2]!, d = H[3]!;
    let e = H[4]!, f = H[5]!, g = H[6]!, h = H[7]!;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i]! + W[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & bb) ^ (a & c) ^ (bb & c);
      const t2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e;
      e = (d + t1) >>> 0;
      d = c; c = bb; bb = a;
      a = (t1 + t2) >>> 0;
    }

    H[0] = (H[0]! + a) >>> 0;
    H[1] = (H[1]! + bb) >>> 0;
    H[2] = (H[2]! + c) >>> 0;
    H[3] = (H[3]! + d) >>> 0;
    H[4] = (H[4]! + e) >>> 0;
    H[5] = (H[5]! + f) >>> 0;
    H[6] = (H[6]! + g) >>> 0;
    H[7] = (H[7]! + h) >>> 0;
  }

  const outView = new DataView(out.buffer, out.byteOffset, out.byteLength);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, H[i]!, false);
}

/** Convenience wrapper returning a fresh digest. */
export function sha256(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(32);
  sha256Into(bytes, out);
  return out;
}

export function sha256Hex(input: string): string {
  const digest = sha256(new TextEncoder().encode(input));
  let hex = '';
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

/**
 * Leading zero BITS of an already-computed digest.
 *
 * ── THE ONE FUNCTION EVERY SIDE MUST SHARE ───────────────────────────
 * Separated from the hashing on purpose, because the two halves have
 * opposite performance needs and only the COUNT has to agree.
 *
 * A client grinds millions of hashes, so it wants the synchronous
 * hand-rolled `sha256Into` above — `crypto.subtle.digest` is async per
 * call and sixteen million promises is a GC benchmark, not a hash rate.
 * The server hashes ONCE per request, so it wants native `node:crypto`,
 * which is far faster for a single call.
 *
 * Both then call THIS. Before it existed, the api's two gates each
 * carried their own count — one walking a mask, one using `clz32` —
 * which happened to agree, and "happened to" is not a property anybody
 * should rely on for a check that rejects every honest client when it
 * drifts.
 */
export function leadingZeroBitsOf(digest: Uint8Array | ArrayLike<number>): number {
  let bits = 0;
  for (let i = 0; i < digest.length; i += 1) {
    const byte = digest[i]!;
    if (byte === 0) {
      bits += 8;
      continue;
    }
    // clz32 of a 1-255 byte is 24-31, so this is its leading zeros
    // within the byte. The first non-zero byte ends the run.
    bits += Math.clz32(byte) - 24;
    break;
  }
  return bits;
}

/**
 * Leading zero BITS of sha256("challenge:nonce"), hashed in JS.
 *
 * The client-side form. The server should call `leadingZeroBitsOf` on a
 * `node:crypto` digest instead — same count, native hash.
 */
export function leadingZeroBits(challenge: string, nonce: string): number {
  return leadingZeroBitsOf(sha256(new TextEncoder().encode(`${challenge}:${nonce}`)));
}

export interface SolveOptions {
  /**
   * Called every `progressEvery` attempts. Lets a UI say "still working"
   * rather than appearing hung — at the ceiling this legitimately takes
   * several seconds, and a silent button is indistinguishable from a broken
   * one.
   */
  onProgress?: (attempts: number) => void;
  progressEvery?: number;
  /**
   * Give up after this many attempts. A safety valve, not a policy: without
   * it a bug in the difficulty (or a hostile server) becomes an unkillable
   * loop in the user's tab.
   */
  maxAttempts?: number;
  /** Cooperative cancel, checked on the same cadence as onProgress. */
  shouldStop?: () => boolean;
}

export interface SolveResult {
  nonce: string;
  attempts: number;
}

/**
 * Find a nonce meeting `difficultyBits`.
 *
 * Expected attempts is 2^bits — 65k at the 16-bit floor (milliseconds), ~16.7M
 * at the 24-bit ceiling (seconds). That spread is the entire design: an
 * occasional contributor never notices, and something grinding out hundreds
 * pays real CPU.
 */
export function solveChallenge(
  challenge: string,
  difficultyBits: number,
  opts: SolveOptions = {},
): SolveResult | null {
  const progressEvery = opts.progressEvery ?? 50_000;
  // 64x the expected work. Finding nothing by then is a bug, not bad luck:
  // the odds of an honest miss are around e^-64.
  const maxAttempts = opts.maxAttempts ?? Math.min(2 ** difficultyBits * 64, 2 ** 31);

  const encoder = new TextEncoder();
  const digest = new Uint8Array(32);
  const prefix = `${challenge}:`;

  for (let nonce = 0; nonce < maxAttempts; nonce++) {
    sha256Into(encoder.encode(prefix + nonce), digest);

    let bits = 0;
    for (const byte of digest) {
      if (byte === 0) {
        bits += 8;
        continue;
      }
      bits += Math.clz32(byte) - 24;
      break;
    }

    if (bits >= difficultyBits) return { nonce: String(nonce), attempts: nonce + 1 };

    if (nonce > 0 && nonce % progressEvery === 0) {
      opts.onProgress?.(nonce);
      if (opts.shouldStop?.()) return null;
    }
  }
  return null;
}
