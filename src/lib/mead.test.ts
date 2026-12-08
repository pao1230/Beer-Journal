import { describe, expect, it } from "vitest";
import { backsweetenHoney, freeSo2Target, goFerm, kMetaGrams, molecularFraction, sgToBrix, sorbateGrams, sugarBreak, tosna } from "./mead";

describe("sgToBrix", () => {
  it("matches known pairs", () => {
    expect(sgToBrix(1.0)).toBeCloseTo(0, 0);
    expect(sgToBrix(1.1)).toBeCloseTo(23.8, 0);
  });
});

describe("TOSNA 2.0", () => {
  it("doses Fermaid-O by Brix, yeast need and gallons, in four equal parts", () => {
    // 1.100 ≈ 23.8 °Bx; 238 × 0.9 ÷ 50 ≈ 4.29 g/gal; 10 L = 2.64 gal
    const r = tosna({ og: 1.1, volumeL: 10, need: "medium" });
    expect(r.totalG).toBeCloseTo(11.3, 0);
    expect(r.additions).toHaveLength(4);
    expect(r.additions.reduce((s, a) => s + a.grams, 0)).toBeCloseTo(r.totalG, 6);
    expect(r.additions.map((a) => a.hours)).toEqual([24, 48, 72, null]);
  });
  it("scales with the yeast's nitrogen need", () => {
    const low = tosna({ og: 1.1, volumeL: 10, need: "low" }).totalG;
    const high = tosna({ og: 1.1, volumeL: 10, need: "high" }).totalG;
    expect(high / low).toBeCloseTo(1.25 / 0.75, 6);
  });
  it("puts the 1/3 sugar break a third of the way to 1.000", () => {
    expect(sugarBreak(1.12)).toBeCloseTo(1.08, 6);
  });
  it("rehydrates with 1.25× Go-Ferm in 20× water", () => {
    expect(goFerm(5)).toEqual({ goFermG: 6.25, waterMl: 125 });
  });
});

describe("stabilizing", () => {
  it("needs more free SO₂ as pH rises", () => {
    expect(molecularFraction(3.5)).toBeCloseTo(0.02, 2);
    expect(freeSo2Target(3.5)).toBeCloseTo(40, 0);
    expect(freeSo2Target(3.8)).toBeGreaterThan(freeSo2Target(3.4));
  });
  it("converts free SO₂ to potassium metabisulfite", () => {
    // 50 mg/L × 19 L = 950 mg SO₂ ÷ 0.576 ≈ 1.65 g
    expect(kMetaGrams(50, 19)).toBeCloseTo(1.65, 2);
  });
  it("doses sorbate for 200 mg/L sorbic acid", () => {
    expect(sorbateGrams(19)).toBeCloseTo(5.14, 2);
  });
});

describe("backsweetening", () => {
  it("adds about 1 lb of honey per 7 points in 5 gallons", () => {
    // The rule of thumb ignores the honey's own volume, so the exact figure is a little higher.
    expect(backsweetenHoney(18.93, 1.0, 1.007)).toBeGreaterThan(454);
    expect(backsweetenHoney(18.93, 1.0, 1.007)).toBeLessThan(470);
  });
  it("counts the honey's own volume", () => {
    // Without the volume correction this would be 10 × 19 000 ÷ 292 ≈ 650 g
    expect(backsweetenHoney(19, 1.0, 1.01)).toBeCloseTo(667, 0);
  });
  it("adds nothing when already at or above the target", () => {
    expect(backsweetenHoney(19, 1.012, 1.01)).toBe(0);
  });
});
