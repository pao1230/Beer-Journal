"use client";

import { useState } from "react";
import { Field, Input, Select } from "@/components/ui";
import { fmtSg } from "@/lib/brewing";
import { goFerm, NITROGEN_NEEDS, tosna, type NitrogenNeed } from "@/lib/mead";
import { useI18n } from "@/lib/i18n/client";

const toNum = (s: string) => (s.trim() === "" ? NaN : Number(s));
const g1 = (n: number) => `${n.toFixed(1)} g`;

/** Staggered Fermaid-O additions (TOSNA 2.0) for a mead's primary, with dates from the brew day. */
export function TosnaCalculator(props: { og: number | null; volumeL: number; yeastG: number | null; brewDate: string }) {
  const { t, date } = useI18n();
  const [og, setOg] = useState(props.og == null ? "" : String(props.og));
  const [volume, setVolume] = useState(String(props.volumeL));
  const [need, setNeed] = useState<NitrogenNeed>("medium");
  const [yeast, setYeast] = useState(props.yeastG == null ? "" : String(props.yeastG));
  const [o, v, y] = [toNum(og), toNum(volume), toNum(yeast)];
  const valid = Number.isFinite(o) && o > 1 && o < 1.2 && Number.isFinite(v) && v > 0;
  const r = valid ? tosna({ og: o, volumeL: v, need }) : null;
  const rehydrate = Number.isFinite(y) && y > 0 ? goFerm(y) : null;
  const pitched = new Date(`${props.brewDate}T12:00:00`);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Field label="OG">
          <Input type="number" step="0.001" min="1" max="1.2" inputMode="decimal" value={og} onChange={(e) => setOg(e.target.value)} placeholder="1.110" />
        </Field>
        <Field label={t("Must volume (L)")}>
          <Input type="number" step="0.1" min="0" inputMode="decimal" value={volume} onChange={(e) => setVolume(e.target.value)} />
        </Field>
        <Field label={t("Yeast nitrogen need")} hint={t("From the yeast's data sheet")}>
          <Select value={need} onChange={(e) => setNeed(e.target.value as NitrogenNeed)}>
            {(Object.keys(NITROGEN_NEEDS) as NitrogenNeed[]).map((k) => (
              <option key={k} value={k}>
                {t(NITROGEN_NEEDS[k].label)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("Dry yeast (g)")}>
          <Input type="number" step="0.5" min="0" inputMode="decimal" value={yeast} onChange={(e) => setYeast(e.target.value)} />
        </Field>
      </div>
      {r && (
        <div role="status" className="flex flex-col gap-2 text-sm">
          <table className="w-full tabular-nums">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 pr-2 font-medium">{t("When")}</th>
                <th className="py-1 pr-2 font-medium">{t("Date")}</th>
                <th className="py-1 text-right font-medium">Fermaid-O</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {r.additions.map((a) => (
                <tr key={a.label}>
                  <td className="py-1.5 pr-2">
                    {t(a.label)}
                    {a.hours == null && <span className="text-muted-foreground"> · SG {fmtSg(r.sugarBreakSg)}</span>}
                  </td>
                  <td className="py-1.5 pr-2 text-muted-foreground">
                    {date(new Date(pitched.getTime() + (a.hours ?? 24 * 7) * 3_600_000))}
                    {a.hours == null && ` ${t("at the latest")}`}
                  </td>
                  <td className="py-1.5 text-right font-semibold">{g1(a.grams)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="py-1.5 pr-2">{t("Total")}</td>
                <td className="py-1.5 pr-2 text-muted-foreground">{(r.totalG / v).toFixed(2)} g/L</td>
                <td className="py-1.5 text-right">{g1(r.totalG)}</td>
              </tr>
            </tbody>
          </table>
          {rehydrate && (
            <p className="rounded-md bg-muted px-3 py-2">
              {t("Rehydrate the yeast in {go} Go-Ferm and {ml} ml of water at 43 °C.", {
                go: g1(rehydrate.goFermG),
                ml: Math.round(rehydrate.waterMl),
              })}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t("TOSNA 2.0 with Fermaid-O only. Mix each addition into a little must first and degas before adding — it foams. Record the total as Nutrient total above.")}
          </p>
        </div>
      )}
    </div>
  );
}

