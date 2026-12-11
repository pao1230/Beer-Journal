import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import { ACTIVE_STATUSES } from "@/lib/active-brews";
import { batchLabel, fmtNum } from "@/lib/brewing";
import { db } from "@/lib/db";
import { isLocale, LOCALES, makeT, type Locale, type T } from "@/lib/i18n/core";
import { brewReminders, dueReminders, todayIn, type Reminder } from "@/lib/reminders";

/** Reminders follow the brewer's calendar, not the server's (Vercel runs in UTC). */
export const REMINDER_TIME_ZONE = process.env.REMINDER_TIME_ZONE || "Asia/Bangkok";

export const vapidPublicKey = () => process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

export function pushConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function configure() {
  if (!pushConfigured()) throw new Error("Push notifications are not set up (VAPID keys missing)");
  setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:brewing-journal@example.com",
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
}

export type BrewReminder = Reminder & { brewId: number; brew: string };

/** Every dated reminder of every unfinished brew, soonest first. */
export async function loadReminders(t: T): Promise<BrewReminder[]> {
  const brews = await db.brewSession.findMany({
    where: { status: { in: ACTIVE_STATUSES } },
    select: {
      id: true,
      batchNumber: true,
      brewDate: true,
      recipe: { select: { name: true } },
      recipeVersion: { select: { fermentationSteps: { orderBy: { stepOrder: "asc" }, select: { name: true, temperature: true, days: true } } } },
      ingredients: {
        where: { stage: { in: ["DRY_HOP", "FERMENTATION"] } },
        orderBy: { sortOrder: "asc" },
        select: { nameSnapshot: true, stage: true, additionTime: true, plannedAmount: true, actualAmount: true, unit: true, ingredient: { select: { type: true } } },
      },
    },
  });
  return brews
    .flatMap((b) =>
      brewReminders(
        b.id,
        b.brewDate,
        b.recipeVersion.fermentationSteps,
        b.ingredients.map((i) => ({
          name: i.nameSnapshot,
          stage: i.stage,
          type: i.ingredient?.type ?? null,
          day: i.additionTime,
          amount: i.actualAmount ?? i.plannedAmount,
          unit: i.unit,
        })),
        t,
      ).map((r) => ({ ...r, brewId: b.id, brew: batchLabel(b.recipe.name, b.batchNumber) })),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.brew.localeCompare(b.brew));
}

type Payload = { title: string; body: string; url: string; tag?: string };

/** Sends to every saved device; drops devices the push service says are gone. Returns how many got it. */
export async function pushToAll(payload: (t: T, locale: Locale) => Payload) {
  configure();
  const subs = await db.pushSubscription.findMany();
  let delivered = 0;
  await Promise.all(
    subs.map(async (s) => {
      const locale: Locale = isLocale(s.locale) ? s.locale : "th";
      const t = makeT(locale);
      try {
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload(t, locale)), { TTL: 60 * 60 * 24 });
        delivered++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        else console.error("push failed", status, e);
      }
    }),
  );
  return delivered;
}

/** Pushes each reminder that is due and hasn't gone out yet. Run once a day (or more often). */
export async function sendDueReminders(now = new Date()) {
  const today = todayIn(REMINDER_TIME_ZONE, now);
  if ((await db.pushSubscription.count()) === 0) return { today, sent: [] as string[] };
  // Item text ("Fermentation plan finished", "Dry hop") is per-language: work the reminders out in each.
  const due = Object.fromEntries(
    await Promise.all(LOCALES.map(async (l) => [l, new Map(dueReminders(await loadReminders(makeT(l)), today).map((r) => [r.key, r]))] as const)),
  ) as Record<Locale, Map<string, BrewReminder>>;
  const keys = [...due.th.keys()];
  const already = new Set((await db.sentReminder.findMany({ where: { key: { in: keys } } })).map((r) => r.key));

  const sent: string[] = [];
  for (const key of keys) {
    if (already.has(key)) continue;
    // Record first so an error halfway can't send the same reminder again on the next run.
    await db.sentReminder.create({ data: { key } });
    const delivered = await pushToAll((t, locale) => {
      const r = due[locale].get(key) ?? due.th.get(key)!;
      return {
        title: `${r.brew} · ${t("Day {n}", { n: fmtNum(r.day) })}`,
        body: r.items.join("\n"),
        url: `/brews/${r.brewId}/steps/FERMENTATION`,
        tag: key,
      };
    });
    // Nobody got it (push service down?): try again on the next run.
    if (delivered === 0) await db.sentReminder.delete({ where: { key } });
    else sent.push(key);
  }
  return { today, sent };
}
