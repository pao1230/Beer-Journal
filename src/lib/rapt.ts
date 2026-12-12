/**
 * RAPT Pill readings: parsing what the RAPT webhook and API send, and summarising them.
 * Pure functions only; the network calls live in rapt-api.ts.
 */
import { abv, attenuation, daysSince } from "@/lib/brewing";

export type RaptReading = { recordedAt: Date; gravity: number | null; temperature: number | null; battery: number | null };

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** RAPT reports gravity either as SG (1.0225) or in points ×1000 (1022.5). */
export function normalizeGravity(v: unknown): number | null {
  let n = toNumber(v);
  if (n == null) return null;
  if (n > 500) n /= 1000;
  if (n < 0.95 || n > 1.25) return null;
  return Math.round(n * 10000) / 10000;
}

function normalizeTemperature(v: unknown): number | null {
  const n = toNumber(v);
  return n == null || n < -20 || n > 120 ? null : Math.round(n * 100) / 100;
}

function normalizeBattery(v: unknown): number | null {
  const n = toNumber(v);
  return n == null || n < 0 || n > 100 ? null : Math.round(n * 10) / 10;
}

function toDate(v: unknown): Date | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Case- and separator-insensitive key lookup: "createdOn", "created_on" and "CreatedOn" all match. */
function pick(obj: Record<string, unknown>, ...keys: string[]): unknown {
  const flat = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");
  const wanted = keys.map(flat);
  for (const w of wanted) {
    for (const [k, v] of Object.entries(obj)) if (flat(k) === w && v != null && v !== "") return v;
  }
  return undefined;
}

const TIME_KEYS = ["createdOn", "created_date", "createdDate", "created", "timestamp", "time", "date", "recordedAt"];

/** One telemetry item from the RAPT API (or a webhook body); null when it has no usable time or values. */
export function parseTelemetry(item: unknown, fallbackTime?: Date): RaptReading | null {
  if (!item || typeof item !== "object") return null;
  const o = item as Record<string, unknown>;
  const recordedAt = toDate(pick(o, ...TIME_KEYS)) ?? fallbackTime ?? null;
  if (!recordedAt) return null;
  // Brewfather-style streams say their units: temp_unit "F", gravity_unit "P" (°Plato).
  const tempUnit = String(pick(o, "temp_unit", "temperature_unit", "tempUnit") ?? "C").toUpperCase();
  const gravityUnit = String(pick(o, "gravity_unit", "gravityUnit") ?? "G").toUpperCase();
  let temp = toNumber(pick(o, "temperature", "temp"));
  if (temp != null && tempUnit.startsWith("F")) temp = (temp - 32) / 1.8;
  let gravity = pick(o, "gravity", "sg", "specificGravity");
  const plato = gravityUnit.startsWith("P") ? toNumber(gravity) : null;
  if (plato != null) gravity = 1 + plato / (258.6 - (plato / 258.2) * 227.1);
  const reading = {
    recordedAt,
    gravity: normalizeGravity(gravity),
    temperature: normalizeTemperature(temp),
    battery: normalizeBattery(pick(o, "battery", "batteryLevel")),
  };
  return reading.gravity == null && reading.temperature == null ? null : reading;
}

export type WebhookReading = { deviceId: string | null; deviceName: string | null; reading: RaptReading };

/** A RAPT webhook body: device id/name plus one reading. Time defaults to when it arrived. */
export function parseWebhook(body: unknown, now = new Date()): WebhookReading | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const o = body as Record<string, unknown>;
  const reading = parseTelemetry(o, now);
  if (!reading) return null;
  // A time in the future (wrong clock or time zone) would sit off the end of the chart.
  if (reading.recordedAt.getTime() > now.getTime() + HOUR_MS) reading.recordedAt = now;
  const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() || null : null);
  return {
    deviceId: text(pick(o, "device_id", "hydrometer_id", "deviceId", "hydrometerId", "id")),
    deviceName: text(pick(o, "device_name", "display_name", "hydrometer_name", "name")),
    reading,
  };
}

/** Does a brew's linked device match what the webhook named? Ids exactly, names ignoring case. */
export function matchesDevice(link: { id: string | null; name: string | null }, sent: { deviceId: string | null; deviceName: string | null }) {
  if (link.id && sent.deviceId && link.id.toLowerCase() === sent.deviceId.toLowerCase()) return true;
  return Boolean(link.name && sent.deviceName && link.name.trim().toLowerCase() === sent.deviceName.toLowerCase());
}

/** Averages readings per brew day, shaped like the manual log so the charts take both. */
export function dailyReadings(brewDate: Date, readings: RaptReading[]) {
  const days = new Map<number, { g: number[]; t: number[] }>();
  for (const r of readings) {
    const d = daysSince(brewDate, r.recordedAt);
    const bucket = days.get(d) ?? { g: [], t: [] };
    if (r.gravity != null) bucket.g.push(r.gravity);
    if (r.temperature != null) bucket.t.push(r.temperature);
    days.set(d, bucket);
  }
  const mean = (a: number[], dp: number) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10 ** dp) / 10 ** dp : null);
  return [...days.entries()]
    .sort(([a], [b]) => a - b)
    .map(([day, b]) => ({ day, gravity: mean(b.g, 4), temperature: mean(b.t, 1) }));
}

/**
 * Adds daily RAPT averages to the manual log for the charts. A day with a manual reading keeps
 * it (a hydrometer sample beats the floating one); RAPT fills the other days and fields.
 */
export function mergeDaily<L extends { date: Date; gravity: number | null; temperature: number | null; ph: number | null }>(
  brewDate: Date,
  logs: L[],
  readings: RaptReading[],
) {
  const out: { date: Date; gravity: number | null; temperature: number | null; ph: number | null }[] = [...logs];
  for (const d of dailyReadings(brewDate, readings)) {
    const manual = logs.filter((l) => daysSince(brewDate, l.date) === d.day);
    const gravity = manual.some((l) => l.gravity != null) ? null : d.gravity;
    const temperature = manual.some((l) => l.temperature != null) ? null : d.temperature;
    if (gravity == null && temperature == null) continue;
    out.push({ date: new Date(brewDate.getTime() + d.day * DAY_MS), gravity, temperature, ph: null });
  }
  return out;
}

export type RaptSummary = {
  latest: RaptReading;
  gravity: number | null;
  /** Gravity points dropped per day over roughly the last 24 hours (positive = fermenting). */
  velocity: number | null;
  abv: number | null;
  attenuation: number | null;
  /** Gravity moved no more than 0.001 over the last 3 days of readings. */
  stable: boolean;
};

/** Latest reading plus the numbers the RAPT app shows: velocity, ABV, attenuation, and whether it has settled. */
export function summarize(readings: RaptReading[], og: number | null): RaptSummary | null {
  const sorted = [...readings].sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  const latest = sorted.at(-1);
  if (!latest) return null;
  const withGravity = sorted.filter((r) => r.gravity != null);
  const last = withGravity.at(-1);
  const gravity = last?.gravity ?? null;
  const end = last?.recordedAt.getTime() ?? 0;

  let velocity: number | null = null;
  const dayAgo = withGravity.filter((r) => r.recordedAt.getTime() <= end - 20 * HOUR_MS).at(-1);
  if (last && dayAgo) {
    const days = (end - dayAgo.recordedAt.getTime()) / DAY_MS;
    if (days <= 3) velocity = Math.round((((dayAgo.gravity! - last.gravity!) * 1000) / days) * 100) / 100;
  }

  const window = withGravity.filter((r) => r.recordedAt.getTime() >= end - 3 * DAY_MS);
  const covers3Days = withGravity.length > 0 && end - withGravity[0].recordedAt.getTime() >= 3 * DAY_MS;
  const gs = window.map((r) => r.gravity!);
  const stable = covers3Days && gs.length >= 3 && Math.max(...gs) - Math.min(...gs) <= 0.001 + 1e-9;

  return { latest, gravity, velocity, abv: abv(og, gravity), attenuation: attenuation(og, gravity), stable };
}
