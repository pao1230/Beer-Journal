import { describe, expect, it } from "vitest";
import { makeT } from "@/lib/i18n/core";
import { brewReminders, dueReminders, todayIn } from "./reminders";

const t = makeT("en");
const brewDate = new Date("2026-12-01T12:00:00Z");
const plan = [
  { name: "Primary", temperature: 19, days: 14 },
  { name: "Diacetyl rest", temperature: 21, days: 3 },
  { name: "Cold crash", temperature: 2, days: 2 },
];

describe("brewReminders", () => {
  it("reminds at the start of each later step and at the end of the plan", () => {
    const r = brewReminders(7, brewDate, plan, [], t);
    expect(r.map((x) => [x.day, x.date, x.items])).toEqual([
      [14, "2026-12-15", ["Diacetyl rest · 21°C"]],
      [17, "2026-12-18", ["Cold crash · 2°C"]],
      [19, "2026-12-20", ["Fermentation plan finished"]],
    ]);
    expect(r[0].key).toBe("brew:7:2026-12-15");
  });

  it("adds dry hops on their day and merges them with a step starting that day", () => {
    const r = brewReminders(1, brewDate, plan, [
      { name: "Citra", stage: "DRY_HOP", type: "HOP", day: 14, amount: 50, unit: "g" },
      { name: "Mosaic", stage: "DRY_HOP", type: "HOP", day: 5, amount: null, unit: "g" },
      { name: "US-05", stage: "FERMENTATION", type: "YEAST", day: 0, amount: 11.5, unit: "g" },
      { name: "Honey", stage: "FERMENTATION", type: "HONEY", day: 3, amount: 1, unit: "kg" },
      { name: "Vanilla", stage: "FERMENTATION", type: "SPICE", day: 10, amount: 2, unit: "pcs" },
    ], t);
    expect(r.slice(0, 3).map((x) => [x.day, x.items])).toEqual([
      [5, ["Dry hop: Mosaic"]],
      [10, ["Add to fermenter: Vanilla 2 pcs"]],
      [14, ["Diacetyl rest · 21°C", "Dry hop: Citra 50 g"]],
    ]);
  });

  it("stops dating steps after one without a length", () => {
    const r = brewReminders(1, brewDate, [plan[0], { name: "Condition", temperature: null, days: null }, plan[2]], [], t);
    expect(r.map((x) => [x.day, x.items])).toEqual([[14, ["Condition"]]]);
  });
});

describe("dueReminders", () => {
  it("keeps today and the last two days only", () => {
    const r = brewReminders(1, brewDate, plan, [], t);
    expect(dueReminders(r, "2026-12-15").map((x) => x.day)).toEqual([14]);
    expect(dueReminders(r, "2026-12-17").map((x) => x.day)).toEqual([14]);
    expect(dueReminders(r, "2026-12-18").map((x) => x.day)).toEqual([17]);
    expect(dueReminders(r, "2026-12-14")).toEqual([]);
  });
});

it("todayIn uses the brewer's time zone", () => {
  expect(todayIn("Asia/Bangkok", new Date("2026-12-10T18:00:00Z"))).toBe("2026-12-11");
  expect(todayIn("UTC", new Date("2026-12-10T18:00:00Z"))).toBe("2026-12-10");
});
