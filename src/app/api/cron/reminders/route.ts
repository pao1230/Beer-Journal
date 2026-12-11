import { pushConfigured, sendDueReminders } from "@/lib/push";

/**
 * Called once a day by Vercel Cron (vercel.json) or any outside scheduler. Vercel sends
 * `Authorization: Bearer $CRON_SECRET`; other schedulers can send the same header.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!pushConfigured()) return Response.json({ error: "VAPID keys are not set" }, { status: 500 });
  return Response.json(await sendDueReminders());
}
