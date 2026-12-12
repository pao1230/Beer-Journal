import { revalidatePath } from "next/cache";
import { raptApiConfigured, syncActiveBrews } from "@/lib/rapt-api";

/** Daily catch-up from the RAPT API (vercel.json), in case webhook calls were missed. Same auth as reminders. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!raptApiConfigured()) return Response.json({ skipped: "RAPT_USERNAME / RAPT_API_SECRET are not set" });
  const results = await syncActiveBrews();
  if (results.some((r) => r.added)) revalidatePath("/", "layout");
  return Response.json(results);
}
