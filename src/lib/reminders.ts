import { fmtNum } from "@/lib/brewing";
import type { T } from "@/lib/i18n/core";

/** One thing to do on a given day of a brew, counted from brew day (day 0). */
export type Reminder = {
  /** Stable per brew and day, so a reminder is sent once and a moved date sends again. */
  key: string;
  day: number;
  /** YYYY-MM-DD */
  date: string;
  /** Short lines: "Cold crash · 2°C", "Dry hop: Citra 50 g". */
  items: string[];
};

export type PlanStep = { name: string; temperature: number | null; days: number | null };
export type DayAddition = { name: string; stage: string; type: string | null; day: number | null; amount: number | null; unit: string };

const DAY_MS = 86_400_000;

/** Calendar date (YYYY-MM-DD) of a brew-relative day. Brew dates are stored at noon, so UTC is safe. */
export function dayDate(brewDate: Date, day: number) {
  return new Date(brewDate.getTime() + Math.round(day * DAY_MS)).toISOString().slice(0, 10);
}

/** Today's date (YYYY-MM-DD) in the given time zone. */
export function todayIn(timeZone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Additions that happen on a fermentation day: dry hops, and fermentation-stage extras that aren't the must or the yeast. */
function isDayAddition(a: DayAddition) {
  if (a.stage === "DRY_HOP") return true;
  return a.stage === "FERMENTATION" && !["YEAST", "HONEY", "SYRUP", "WATER"].includes(a.type ?? "");
}

/**
 * The days something needs doing after brew day: the start of each later fermentation-plan step
 * (new temperature, dry hop, cold crash…), dry-hop and other fermentation additions on their day,
 * and the end of the plan. Steps after one without a length can't be dated and are left out.
 */
export function brewReminders(brewId: number, brewDate: Date, plan: PlanStep[], additions: DayAddition[], t: T): Reminder[] {
  const byDay = new Map<number, string[]>();
  const add = (day: number, text: string) => byDay.set(day, [...(byDay.get(day) ?? []), text]);

  let start = 0;
  plan.forEach((step, i) => {
    if (i > 0 && start > 0) add(start, [step.name, step.temperature != null && `${fmtNum(step.temperature)}°C`].filter(Boolean).join(" · "));
    if (step.days == null || !Number.isFinite(start)) {
      start = NaN;
      return;
    }
    start += step.days;
    if (i === plan.length - 1 && start > 0) add(start, t("Fermentation plan finished"));
  });

  for (const a of additions) {
    if (!isDayAddition(a) || a.day == null || a.day <= 0) continue;
    const label = a.stage === "DRY_HOP" ? t("Dry hop") : t("Add to fermenter");
    add(a.day, `${label}: ${a.name}${a.amount != null ? ` ${fmtNum(a.amount, a.unit)}` : ""}`);
  }

  return [...byDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([day, items]) => {
      const date = dayDate(brewDate, day);
      return { key: `brew:${brewId}:${date}`, day, date, items };
    });
}

/** Reminders that are due today, or in the last few days in case a daily run was missed. */
export function dueReminders(reminders: Reminder[], today: string, graceDays = 2) {
  const earliest = new Date(new Date(`${today}T00:00:00Z`).getTime() - graceDays * DAY_MS).toISOString().slice(0, 10);
  return reminders.filter((r) => r.date <= today && r.date >= earliest);
}
