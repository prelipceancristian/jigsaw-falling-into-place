/**
 * A seeded generator of numbers in [0, 1), returning a closure that advances
 * 32 bits of state per call.
 *
 * Client and server must produce byte-identical sequences from the same seed: a
 * room persists only its seed, and both sides derive every piece shape from it.
 * That makes this algorithm part of the persisted data format — changing it
 * re-shapes every piece of every existing room, which `prng.test.ts` guards with
 * a golden vector. `Math.random` cannot be substituted; it takes no seed.
 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
