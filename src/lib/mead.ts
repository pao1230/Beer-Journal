/**
 * Mead helpers: staggered nutrients (TOSNA 2.0), stabilizing and backsweetening.
 * Volumes are in litres, weights in grams unless the name says otherwise.
 */

const L_PER_GAL = 3.78541;

/** °Brix from specific gravity (standard cubic fit, good to about 1.170). */
export function sgToBrix(sg: number) {
  return ((182.4601 * sg - 775.6821) * sg + 1262.7794) * sg - 669.5622;
}

/** How much nitrogen the yeast needs, from its data sheet. */
export const NITROGEN_NEEDS = {
  low: { label: "Low", factor: 0.75 },
  medium: { label: "Medium", factor: 0.9 },
  high: { label: "High", factor: 1.25 },
} as const;
export type NitrogenNeed = keyof typeof NITROGEN_NEEDS;

export type NutrientAddition = { label: string; hours: number | null; grams: number };

/**
 * TOSNA 2.0 with Fermaid-O only: Brix × 10 × yeast factor ÷ 50 grams per US gallon, split into
 * four equal additions at 24, 48 and 72 hours and at the 1/3 sugar break.
 */
export function tosna(input: { og: number; volumeL: number; need: NitrogenNeed }) {
  const brix = Math.max(0, sgToBrix(input.og));
  const totalG = ((brix * 10 * NITROGEN_NEEDS[input.need].factor) / 50) * (input.volumeL / L_PER_GAL);
  const each = totalG / 4;
  const additions: NutrientAddition[] = [
    { label: "24 hours after pitching", hours: 24, grams: each },
    { label: "48 hours", hours: 48, grams: each },
    { label: "72 hours", hours: 72, grams: each },
    { label: "1/3 sugar break (or day 7, whichever comes first)", hours: null, grams: each },
  ];
  return { brix, totalG, additions, sugarBreakSg: sugarBreak(input.og) };
}

/** Gravity once a third of the sugar is gone, counted from OG down to 1.000. */
export function sugarBreak(og: number) {
  return og - (og - 1) / 3;
}

/** Go-Ferm to rehydrate dry yeast: 1.25 × the yeast weight, in 20 × its weight of 43 °C water. */
export function goFerm(yeastG: number) {
  const g = yeastG * 1.25;
  return { goFermG: g, waterMl: g * 20 };
}

/** Share of free SO₂ in the antimicrobial molecular form at this pH (pKa 1.81). */
export function molecularFraction(ph: number) {
  return 1 / (1 + 10 ** (ph - 1.81));
}

/** Free SO₂ (mg/L) needed to reach 0.8 mg/L molecular SO₂, the usual target for a still, finished mead. */
export function freeSo2Target(ph: number, molecular = 0.8) {
  return molecular / molecularFraction(ph);
}

/** Potassium metabisulfite is 57.6 % SO₂ by weight; a Campden tablet holds about 0.44 g. */
const KMETA_SO2 = 0.576;
export const CAMPDEN_TABLET_G = 0.44;

export function kMetaGrams(freeSo2MgL: number, volumeL: number) {
  return (freeSo2MgL * volumeL) / KMETA_SO2 / 1000;
}

/** Potassium sorbate for 200 mg/L of sorbic acid (the legal wine limit; sorbate is 74 % sorbic acid). */
export function sorbateGrams(volumeL: number, sorbicMgL = 200) {
  return (sorbicMgL / 0.74) * volumeL / 1000;
}

/** Above this the pH is too high to reach 0.8 molecular SO₂ without a sulfite taste. */
export const MAX_PRACTICAL_FREE_SO2 = 80;

/** Honey points: 1 kg in 1 L of finished volume adds ~292 gravity points (35 ppg). */
const HONEY_POINTS_PER_KG_L = (35 * 2.20462) / 0.264172;
/** Honey takes up about 0.7 L per kg (density ~1.42). */
const HONEY_L_PER_KG = 0.704;

/**
 * Honey (g) to raise a stabilized mead from `currentSg` to `targetSg`. Counts the volume the
 * honey itself adds, which matters at dessert sweetness.
 */
export function backsweetenHoney(volumeL: number, currentSg: number, targetSg: number) {
  const p0 = (currentSg - 1) * 1000;
  const pt = (targetSg - 1) * 1000;
  if (pt <= p0) return 0;
  return ((pt - p0) * volumeL * 1000) / (HONEY_POINTS_PER_KG_L - HONEY_L_PER_KG * pt);
}

/** BJCP mead sweetness levels, with a gravity to aim for in each. */
export const SWEETNESS = [
  { label: "Dry mead", sg: 1.0, range: "0.990–1.006" },
  { label: "Semi-sweet", sg: 1.01, range: "1.006–1.015" },
  { label: "Sweet", sg: 1.018, range: "1.012–1.020" },
  { label: "Dessert", sg: 1.025, range: "1.020+" },
] as const;
