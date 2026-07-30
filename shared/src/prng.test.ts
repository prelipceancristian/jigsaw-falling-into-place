import { describe, expect, it } from "vitest";
import { mulberry32 } from "./prng.js";

function take(random: () => number, count: number): number[] {
  return Array.from({ length: count }, () => random());
}

describe("mulberry32", () => {
  it("produces the same sequence for the same seed", () => {
    expect(take(mulberry32(12345), 50)).toEqual(take(mulberry32(12345), 50));
  });

  it("produces different sequences for different seeds", () => {
    expect(take(mulberry32(1), 20)).not.toEqual(take(mulberry32(2), 20));
  });

  it("stays within [0, 1)", () => {
    for (const value of take(mulberry32(987654321), 1000)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  // Locked so a refactor cannot silently re-shape every piece in every
  // existing room — rooms persist only a seed, not their geometry.
  it("matches its golden vector", () => {
    expect(take(mulberry32(12345), 5)).toEqual([
      0.9797282677609473, 0.3067522644996643, 0.484205421525985,
      0.817934412509203, 0.5094283693470061,
    ]);
  });
});
