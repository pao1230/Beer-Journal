import { describe, expect, it } from "vitest";
import { dailyReadings, matchesDevice, mergeDaily, normalizeGravity, parseTelemetry, parseWebhook, summarize, type RaptReading } from "./rapt";

const H = 3_600_000;
const brewDate = new Date("2026-12-03T16:32:00Z");
const at = (hours: number, gravity: number | null, temperature: number | null = 19.5): RaptReading => ({
  recordedAt: new Date(brewDate.getTime() + hours * H),
  gravity,
  temperature,
  battery: 99,
});

describe("normalizeGravity", () => {
  it("accepts SG and points ×1000, rejects nonsense", () => {
    expect(normalizeGravity(1.0225)).toBe(1.0225);
    expect(normalizeGravity(1022.5)).toBe(1.0225);
    expect(normalizeGravity("1.034")).toBe(1.034);
    expect(normalizeGravity("1,034")).toBe(1.034);
    expect(normalizeGravity(0)).toBeNull();
    expect(normalizeGravity("abc")).toBeNull();
    expect(normalizeGravity(null)).toBeNull();
  });
});

describe("parseTelemetry", () => {
  it("reads an API telemetry item", () => {
    expect(parseTelemetry({ createdOn: "2026-12-12T10:05:00Z", gravity: 1022.1, temperature: 19.47, battery: 99.9 })).toEqual({
      recordedAt: new Date("2026-12-12T10:05:00Z"),
      gravity: 1.0221,
      temperature: 19.47,
      battery: 99.9,
    });
  });

  it("skips items without a time or values", () => {
    expect(parseTelemetry({ gravity: 1.02 })).toBeNull();
    expect(parseTelemetry({ createdOn: "2026-12-12T10:05:00Z", battery: 50 })).toBeNull();
  });
});

describe("parseWebhook", () => {
  const now = new Date("2026-12-12T10:00:00Z");

  it("reads a RAPT webhook template with string values", () => {
    const w = parseWebhook(
      { device_id: "abc-123", device_name: "Pill Mead", temperature: "19.5", gravity: "1022.40", battery: "99", created_date: "2026-12-12T09:45:00Z" },
      now,
    );
    expect(w).toEqual({
      deviceId: "abc-123",
      deviceName: "Pill Mead",
      reading: { recordedAt: new Date("2026-12-12T09:45:00Z"), gravity: 1.0224, temperature: 19.5, battery: 99 },
    });
  });

  it("reads a Brewfather-style stream with °F and °Plato", () => {
    const w = parseWebhook({ name: "Pill", temp: 68, temp_unit: "F", gravity: 10, gravity_unit: "P", battery: 80 }, now)!;
    expect(w.deviceName).toBe("Pill");
    expect(w.reading.temperature).toBe(20);
    expect(w.reading.gravity).toBeCloseTo(1.04, 3);
  });

  it("uses the arrival time when the time is missing or in the future", () => {
    expect(parseWebhook({ name: "Pill", gravity: 1.03 }, now)?.reading.recordedAt).toEqual(now);
    expect(parseWebhook({ name: "Pill", gravity: 1.03, timestamp: "2027-01-01T00:00:00Z" }, now)?.reading.recordedAt).toEqual(now);
  });

  it("rejects bodies without readings", () => {
    expect(parseWebhook({ device_name: "Pill" }, now)).toBeNull();
    expect(parseWebhook([1, 2], now)).toBeNull();
    expect(parseWebhook("hello", now)).toBeNull();
  });
});

describe("matchesDevice", () => {
  it("matches by id, or by name ignoring case", () => {
    expect(matchesDevice({ id: "ABC", name: null }, { deviceId: "abc", deviceName: null })).toBe(true);
    expect(matchesDevice({ id: null, name: "Pill Mead " }, { deviceId: "x", deviceName: "pill mead" })).toBe(true);
    expect(matchesDevice({ id: "a", name: "A" }, { deviceId: "b", deviceName: "B" })).toBe(false);
    expect(matchesDevice({ id: null, name: null }, { deviceId: null, deviceName: null })).toBe(false);
  });
});

describe("dailyReadings / mergeDaily", () => {
  const readings = [at(1, 1.04, 18), at(5, 1.038, 19), at(26, 1.03, 20), at(30, 1.028, 20)];

  it("averages per brew day", () => {
    expect(dailyReadings(brewDate, readings)).toEqual([
      { day: 0, gravity: 1.039, temperature: 18.5 },
      { day: 1, gravity: 1.029, temperature: 20 },
    ]);
  });

  it("keeps manual readings and fills the rest from RAPT", () => {
    const logs = [{ date: new Date(brewDate.getTime() + 24 * H), gravity: 1.031, temperature: null, ph: 3.6 }];
    const merged = mergeDaily(brewDate, logs, readings);
    expect(merged).toHaveLength(3);
    expect(merged[1]).toMatchObject({ gravity: 1.039, temperature: 18.5 });
    expect(merged[2]).toMatchObject({ gravity: null, temperature: 20 });
  });
});

describe("summarize", () => {
  it("works out velocity, ABV and attenuation from the latest reading", () => {
    const s = summarize([at(0, 1.034), at(24, 1.032), at(48, 1.0305)], 1.034)!;
    expect(s.gravity).toBe(1.0305);
    expect(s.velocity).toBeCloseTo(1.5);
    expect(s.attenuation).toBeCloseTo(10.29, 1);
    expect(s.abv).toBeGreaterThan(0.4);
    expect(s.stable).toBe(false);
  });

  it("flags a gravity that has held for 3 days", () => {
    const flat = Array.from({ length: 20 }, (_, i) => at(i * 6, i < 4 ? 1.01 + (4 - i) * 0.002 : 1.0101 - (i % 2) * 0.0005));
    expect(summarize(flat, 1.034)!.stable).toBe(true);
  });

  it("needs readings to summarise", () => {
    expect(summarize([], 1.05)).toBeNull();
  });
});
