"use client";

import { useState } from "react";
import { Field, Input } from "@/components/ui";
import { fmtSg } from "@/lib/brewing";
import {
  backsweetenHoney,
  CAMPDEN_TABLET_G,
  freeSo2Target,
  kMetaGrams,
  MAX_PRACTICAL_FREE_SO2,
  sorbateGrams,
  SWEETNESS,
} from "@/lib/mead";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/client";

const toNum = (s: string) => (s.trim() === "" ? NaN : Number(s));
const fin = (n: number) => Number.isFinite(n);

function Result({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-md bg-muted px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}

/** K-meta and sorbate to stop fermentation, then honey to reach a chosen sweetness. */
export function StabilizeCalculator(props: { volumeL: number; ph: number | null; currentSg: number | null; targetSg: number | null }) {
  const { t } = useI18n();
  const [volume, setVolume] = useState(String(props.volumeL));
  const [ph, setPh] = useState(String(props.ph ?? 3.6));
  const [current, setCurrent] = useState(props.currentSg == null ? "" : String(props.currentSg));
  const [target, setTarget] = useState(String(props.targetSg ?? 1.01));
  const [v, p, c, tg] = [toNum(volume), toNum(ph), toNum(current), toNum(target)];
  const okVolume = fin(v) && v > 0;
  const okPh = fin(p) && p >= 2.5 && p <= 4.5;

  const free = okPh ? freeSo2Target(p) : NaN;
  // At high pH the 0.8 molecular target needs too much; cap it and say so.
  const capped = free > MAX_PRACTICAL_FREE_SO2;
  const freeDose = capped ? MAX_PRACTICAL_FREE_SO2 : free;
  const kmeta = okVolume && okPh ? kMetaGrams(freeDose, v) : NaN;
  const honey = okVolume && fin(c) && fin(tg) ? backsweetenHoney(v, c, tg) : NaN;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Field label={t("Volume (L)")}>
          <Input type="number" step="0.1" min="0" inputMode="decimal" value={volume} onChange={(e) => setVolume(e.target.value)} />
        </Field>
        <Field label="pH">
          <Input type="number" step="0.01" min="2.5" max="4.5" inputMode="decimal" value={ph} onChange={(e) => setPh(e.target.value)} />
        </Field>
        <Field label={t("Current SG")}>
          <Input type="number" step="0.001" min="0.98" max="1.2" inputMode="decimal" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="0.998" />
        </Field>
        <Field label={t("Target SG")}>
          <Input type="number" step="0.001" min="0.98" max="1.2" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        </Field>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Sweetness")}>
        {SWEETNESS.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => setTarget(s.sg.toFixed(3))}
            className={cn(
              "min-h-8 rounded-full px-3 text-xs",
              fin(tg) && Math.abs(tg - s.sg) < 1e-6 ? "bg-primary font-medium text-primary-foreground" : "bg-muted hover:bg-border",
            )}
          >
            {t(s.label)} <span className="opacity-70">{s.range}</span>
          </button>
        ))}
      </div>

      {okVolume && (
        <div role="status" className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          <Result
            label={t("1. Potassium metabisulfite")}
            value={fin(kmeta) ? `${kmeta.toFixed(2)} g` : "–"}
            note={
              fin(kmeta)
                ? t("{ppm} ppm free SO₂ · ≈ {n} Campden tablets", { ppm: Math.round(freeDose), n: (kmeta / CAMPDEN_TABLET_G).toFixed(1) })
                : t("Enter a pH between 2.5 and 4.5")
            }
          />
          <Result label={t("2. Potassium sorbate")} value={`${sorbateGrams(v).toFixed(1)} g`} note={t("200 mg/L sorbic acid")} />
          <Result
            label={t("3. Honey to backsweeten")}
            value={fin(honey) ? `${Math.round(honey)} g` : "–"}
            note={fin(honey) ? (honey > 0 ? `${fmtSg(c)} → ${fmtSg(tg)}` : t("Already at or above the target")) : t("Enter the current SG")}
          />
        </div>
      )}
      {capped && (
        <p className="rounded-md border border-warning-border bg-warning-bg p-3 text-sm">
          {t("At pH {ph} reaching 0.8 ppm molecular SO₂ would take {ppm} ppm free SO₂, which you would taste. Dosed at {cap} ppm instead — keep it cold or lower the pH.", {
            ph: p,
            ppm: Math.round(free),
            cap: MAX_PRACTICAL_FREE_SO2,
          })}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t("Only stabilize a mead that has finished (same SG three days apart) and cleared. Add sulfite and sorbate together, wait 24 hours, then dissolve the honey in a little mead and stir it in gently. Sweetness levels are the BJCP mead guidelines.")}
      </p>
    </div>
  );
}
