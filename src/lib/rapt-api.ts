import "server-only";
import { ACTIVE_STATUSES } from "@/lib/active-brews";
import { db } from "@/lib/db";
import { matchesDevice, parseTelemetry, type RaptReading, type WebhookReading } from "@/lib/rapt";
import { UserError } from "@/lib/user-error";

/**
 * RAPT cloud API (https://api.rapt.io). Sign-in is the RAPT account email plus an API secret made
 * in the RAPT portal (Manage Account → API Secrets), never the account password.
 */
const TOKEN_URL = "https://id.rapt.io/connect/token";
const API_URL = "https://api.rapt.io";

export function raptApiConfigured() {
  return Boolean(process.env.RAPT_USERNAME && process.env.RAPT_API_SECRET);
}

export function raptWebhookConfigured() {
  return Boolean(process.env.RAPT_WEBHOOK_SECRET);
}

let cachedToken: { value: string; expires: number } | null = null;

async function token() {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  if (!raptApiConfigured()) throw new UserError("RAPT API is not set up (RAPT_USERNAME / RAPT_API_SECRET)");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: "rapt-user",
      grant_type: "password",
      username: process.env.RAPT_USERNAME!,
      password: process.env.RAPT_API_SECRET!,
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new UserError("RAPT sign-in failed ({status}): check RAPT_USERNAME and RAPT_API_SECRET", { status: res.status });
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new UserError("RAPT sign-in failed ({status}): check RAPT_USERNAME and RAPT_API_SECRET", { status: res.status });
  cachedToken = { value: json.access_token, expires: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return cachedToken.value;
}

async function get(path: string, params: Record<string, string> = {}) {
  const url = new URL(path, API_URL);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${await token()}`, Accept: "application/json" }, cache: "no-store" });
  if (res.status === 401) cachedToken = null;
  if (!res.ok) throw new UserError("RAPT API error ({status})", { status: res.status });
  return res.json() as Promise<unknown>;
}

export type Hydrometer = { id: string; name: string };

export async function listHydrometers(): Promise<Hydrometer[]> {
  const data = await get("/api/Hydrometers/GetHydrometers");
  if (!Array.isArray(data)) return [];
  return data.flatMap((h) => {
    const o = h as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id : null;
    return id ? [{ id, name: typeof o.name === "string" && o.name ? o.name : id }] : [];
  });
}

async function telemetry(hydrometerId: string, start: Date, end: Date): Promise<RaptReading[]> {
  const data = await get("/api/Hydrometers/GetTelemetry", {
    hydrometerId,
    startDate: start.toISOString(),
    endDate: end.toISOString(),
  });
  return Array.isArray(data) ? data.flatMap((d) => parseTelemetry(d) ?? []) : [];
}

/** Stores readings once each (same brew + time = same reading). Returns how many were new. */
export async function storeReadings(brewSessionId: number, readings: RaptReading[]) {
  if (readings.length === 0) return 0;
  const res = await db.hydrometerReading.createMany({
    data: readings.map((r) => ({ brewSessionId, ...r })),
    skipDuplicates: true,
  });
  return res.count;
}

const DAY_MS = 86_400_000;
/** The API is asked in slices so one call never covers a whole long mead ferment. */
const SLICE_DAYS = 7;

/** Pulls everything since the last stored reading (or the brew day) for one linked brew. */
export async function syncBrew(brewSessionId: number) {
  const brew = await db.brewSession.findUniqueOrThrow({
    where: { id: brewSessionId },
    select: { brewDate: true, raptHydrometerId: true },
  });
  if (!brew.raptHydrometerId) throw new UserError("Link a RAPT Pill first");
  const last = await db.hydrometerReading.findFirst({ where: { brewSessionId }, orderBy: { recordedAt: "desc" }, select: { recordedAt: true } });
  const end = new Date();
  let start = last ? new Date(last.recordedAt.getTime() - 60_000) : brew.brewDate;
  let added = 0;
  while (start < end) {
    const sliceEnd = new Date(Math.min(end.getTime(), start.getTime() + SLICE_DAYS * DAY_MS));
    const readings = await telemetry(brew.raptHydrometerId, start, sliceEnd);
    added += await storeReadings(brewSessionId, readings);
    start = sliceEnd;
  }
  return added;
}

/** Daily cron: syncs every unfinished brew with a linked Pill. */
export async function syncActiveBrews() {
  const brews = await db.brewSession.findMany({
    where: { status: { in: ACTIVE_STATUSES }, raptHydrometerId: { not: null } },
    select: { id: true },
  });
  const results: { brewId: number; added?: number; error?: string }[] = [];
  for (const b of brews) {
    try {
      results.push({ brewId: b.id, added: await syncBrew(b.id) });
    } catch (e) {
      results.push({ brewId: b.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}

/** Webhook: the newest unfinished brew linked to the device that sent it gets the reading. */
export async function storeWebhookReading(w: WebhookReading) {
  const brews = await db.brewSession.findMany({
    where: {
      status: { in: ACTIVE_STATUSES },
      OR: [{ raptHydrometerId: { not: null } }, { raptHydrometerName: { not: null } }],
    },
    orderBy: { brewDate: "desc" },
    select: { id: true, raptHydrometerId: true, raptHydrometerName: true },
  });
  const brew = brews.find((b) => matchesDevice({ id: b.raptHydrometerId, name: b.raptHydrometerName }, w));
  if (!brew) return null;
  // Remember the device id the first time a name-only link hears from it, so API sync works too.
  if (!brew.raptHydrometerId && w.deviceId) {
    await db.brewSession.update({ where: { id: brew.id }, data: { raptHydrometerId: w.deviceId } });
  }
  const added = await storeReadings(brew.id, [w.reading]);
  return { brewId: brew.id, added };
}
