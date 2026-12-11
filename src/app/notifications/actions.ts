"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { getI18n } from "@/lib/i18n/server";
import { pushToAll } from "@/lib/push";

const Subscription = z.object({
  endpoint: z.url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

/** Saves this device for reminders, in the language the app is shown in. */
export async function subscribePush(input: unknown) {
  const s = Subscription.parse(input);
  const { locale } = await getI18n();
  const data = { endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, locale };
  await db.pushSubscription.upsert({ where: { endpoint: s.endpoint }, create: data, update: data });
}

export async function unsubscribePush(endpoint: string) {
  await db.pushSubscription.deleteMany({ where: { endpoint } });
}

/** Sends a test reminder to every saved device; returns how many accepted it. */
export async function sendTestPush() {
  return pushToAll((t) => ({
    title: t("Brewing Journal"),
    body: t("Reminders are on. You'll get one on each day of the fermentation plan."),
    url: "/",
    tag: "test",
  }));
}
