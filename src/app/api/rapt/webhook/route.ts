import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { parseWebhook } from "@/lib/rapt";
import { raptWebhookConfigured, storeWebhookReading } from "@/lib/rapt-api";

function sameSecret(a: string | null, b: string) {
  if (!a) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * RAPT Data Stream (brew.rapt.io → My Integrations → Custom) posts each Pill reading here as JSON. The secret goes in
 * the URL (`?token=…`) or an `Authorization: Bearer …` header. Readings that match no linked brew
 * are acknowledged and dropped, so RAPT keeps the webhook enabled.
 */
export async function POST(request: Request) {
  if (!raptWebhookConfigured()) return Response.json({ error: "RAPT_WEBHOOK_SECRET is not set" }, { status: 500 });
  const secret = process.env.RAPT_WEBHOOK_SECRET!;
  const url = new URL(request.url);
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!sameSecret(url.searchParams.get("token"), secret) && !sameSecret(bearer, secret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return Response.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const reading = parseWebhook(body);
  if (!reading) {
    const keys = body && typeof body === "object" ? Object.keys(body) : [];
    return Response.json({ error: "No gravity or temperature found", keys }, { status: 400 });
  }
  const stored = await storeWebhookReading(reading);
  if (!stored) {
    return Response.json({ stored: false, reason: "No unfinished brew is linked to this device", device: reading.deviceName ?? reading.deviceId });
  }
  if (stored.added > 0) revalidatePath(`/brews/${stored.brewId}`, "layout");
  return Response.json({ stored: true, ...stored });
}
