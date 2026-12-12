import { headers } from "next/headers";
import { BatteryMedium, Gauge, RefreshCw, Thermometer, Unlink } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Button, Card, CardTitle, Field, Input, Select } from "@/components/ui";
import { fmtAbv, fmtSg } from "@/lib/brewing";
import type { T } from "@/lib/i18n/core";
import type { RaptSummary } from "@/lib/rapt";
import { listHydrometers, raptApiConfigured, raptWebhookConfigured, type Hydrometer } from "@/lib/rapt-api";
import { clearRaptReadings, linkRapt, syncRapt, unlinkRapt, useRaptAsFg } from "../../../rapt-actions";

const WEBHOOK_TEMPLATE = `{
  "device_id": "@device_id",
  "device_name": "@device_name",
  "gravity": "@gravity",
  "temperature": "@temperature",
  "battery": "@battery",
  "created_date": "@created_date"
}`;

function ago(t: T, d: Date) {
  const min = Math.max(0, Math.round((Date.now() - d.getTime()) / 60_000));
  if (min < 60) return t("{n} min ago", { n: min });
  if (min < 48 * 60) return t("{n} h ago", { n: Math.round(min / 60) });
  return t("{n} days ago", { n: Math.round(min / 1440) });
}

async function webhookUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-app.vercel.app";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}/api/rapt/webhook?token=RAPT_WEBHOOK_SECRET`;
}

/** RAPT Pill on the fermentation step: link a device, latest reading, sync, and setup help. */
export async function RaptCard({
  t,
  date,
  brew,
  summary,
  readingCount,
}: {
  t: T;
  date: (d: Date) => string;
  brew: { id: number; actualOg: number | null; actualFg: number | null; raptHydrometerId: string | null; raptHydrometerName: string | null };
  summary: RaptSummary | null;
  readingCount: number;
}) {
  const api = raptApiConfigured();
  const webhook = raptWebhookConfigured();
  const linked = Boolean(brew.raptHydrometerId || brew.raptHydrometerName);

  let hydrometers: Hydrometer[] = [];
  let listError: string | null = null;
  if (api && !linked) {
    try {
      hydrometers = await listHydrometers();
    } catch (e) {
      listError = e instanceof Error ? t(e.message) : t("Something went wrong");
    }
  }

  const setup = (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-muted-foreground">{t("How to connect RAPT")}</summary>
      <div className="mt-2 flex flex-col gap-3 text-muted-foreground">
        <div>
          <p className="font-medium text-foreground">
            {t("Webhook (live readings)")} {webhook ? "✓" : `– ${t("not set up")}`}
          </p>
          <ol className="ml-4 list-decimal">
            <li>{t("Add RAPT_WEBHOOK_SECRET (any long random string) to the app's environment variables and redeploy.")}</li>
            <li>{t("brew.rapt.io → profile picture → Manage Account → My Integrations → Create Stream → Custom, with this URL:")}</li>
          </ol>
          <code className="mt-1 block break-all rounded bg-muted px-2 py-1 text-xs text-foreground">{await webhookUrl()}</code>
          <p className="mt-1">
            {t("Replace RAPT_WEBHOOK_SECRET with your secret. If RAPT asks for a JSON payload, use this (Brewfather-style bodies work too):")}
          </p>
          <pre className="mt-1 overflow-x-auto rounded bg-muted px-2 py-1 text-xs text-foreground">{WEBHOOK_TEMPLATE}</pre>
          <p className="mt-1">{t("Then link the Pill below by its name in RAPT.")}</p>
        </div>
        <div>
          <p className="font-medium text-foreground">
            {t("RAPT API (history and daily catch-up)")} {api ? "✓" : `– ${t("not set up")}`}
          </p>
          <p>
            {t("brew.rapt.io → Manage Account → API Secrets → create a secret. Add RAPT_USERNAME (your RAPT email) and RAPT_API_SECRET to the environment variables and redeploy. Readings since the brew day are pulled when you link, on Sync now, and once a day.")}
          </p>
        </div>
      </div>
    </details>
  );

  if (!linked) {
    return (
      <Card>
        <CardTitle>RAPT Pill</CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">{t("Link a RAPT Pill to log gravity and temperature automatically.")}</p>
        {api && hydrometers.length > 0 ? (
          <ActionForm action={linkRapt.bind(null, brew.id)} className="flex flex-wrap items-end gap-2">
            <Field label={t("Hydrometer")} className="min-w-48 flex-1">
              <Select name="hydrometerId" required defaultValue="">
                <option value="" disabled>
                  –
                </option>
                {hydrometers.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit">{t("Link and pull readings")}</Button>
          </ActionForm>
        ) : (
          <ActionForm action={linkRapt.bind(null, brew.id)} className="flex flex-wrap items-end gap-2">
            <Field label={t("Pill name (as in RAPT)")} className="min-w-48 flex-1">
              <Input name="hydrometerName" required placeholder="Pill Mead" />
            </Field>
            <Button type="submit">{t("Link")}</Button>
          </ActionForm>
        )}
        {listError && <p className="mt-2 text-sm text-danger">{listError}</p>}
        {!api && !webhook && <p className="mt-2 rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-sm">{t("RAPT is not set up yet: see below.")}</p>}
        {setup}
      </Card>
    );
  }

  const l = summary?.latest;
  const canUseFg = summary?.gravity != null && (brew.actualOg == null || summary.gravity < brew.actualOg);
  return (
    <Card>
      <CardTitle
        action={
          <form action={unlinkRapt.bind(null, brew.id)}>
            <Button type="submit" variant="ghost" className="min-h-8 px-2 text-xs">
              <Unlink className="size-3.5" />
              {t("Unlink")}
            </Button>
          </form>
        }
      >
        RAPT Pill · {brew.raptHydrometerName ?? brew.raptHydrometerId}
      </CardTitle>

      {summary && l ? (
        <>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
            <div className="flex items-center gap-1.5">
              <Gauge className="size-4 text-muted-foreground" />
              <strong className="tabular-nums">{fmtSg(summary.gravity)}</strong>
            </div>
            <div className="flex items-center gap-1.5">
              <Thermometer className="size-4 text-muted-foreground" />
              <strong className="tabular-nums">{l.temperature == null ? "–" : `${l.temperature.toFixed(1)}°C`}</strong>
            </div>
            <div className="flex items-center gap-1.5">
              <BatteryMedium className="size-4 text-muted-foreground" />
              <span className="tabular-nums">{l.battery == null ? "–" : `${l.battery}%`}</span>
            </div>
            <div>
              <span className="text-muted-foreground">{t("Velocity")}</span>{" "}
              <span className="tabular-nums">{summary.velocity == null ? "–" : t("{n} pts/day", { n: summary.velocity.toFixed(1) })}</span>
            </div>
            <div>
              <span className="text-muted-foreground">ABV</span> <span className="tabular-nums">{fmtAbv(summary.abv)}</span>
            </div>
            <div>
              <span className="text-muted-foreground">{t("Att.")}</span>{" "}
              <span className="tabular-nums">{summary.attenuation == null ? "–" : `${summary.attenuation.toFixed(1)}%`}</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {t("Last reading {ago}", { ago: ago(t, l.recordedAt) })} · {date(l.recordedAt)} ·{" "}
            {t("{n} readings", { n: readingCount })}
            {brew.actualOg == null && ` · ${t("Enter the actual OG for ABV and attenuation")}`}
          </p>
          {summary.stable && (
            <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">
              {t("Gravity has held steady for 3 days: fermentation looks finished.")}
            </p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t("No readings yet.")}</p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {api && brew.raptHydrometerId && (
          <ActionForm action={syncRapt.bind(null, brew.id)}>
            <Button type="submit" variant="secondary">
              <RefreshCw className="size-4" />
              {t("Sync now")}
            </Button>
          </ActionForm>
        )}
        {canUseFg && summary.gravity !== brew.actualFg && (
          <ActionForm action={useRaptAsFg.bind(null, brew.id, summary.gravity!)}>
            <Button type="submit" variant="secondary">
              {t("Save {sg} as actual FG", { sg: fmtSg(summary.gravity) })}
            </Button>
          </ActionForm>
        )}
        {readingCount > 0 && (
          <ActionForm action={clearRaptReadings.bind(null, brew.id)} confirm={t("Delete all {n} RAPT readings of this brew?", { n: readingCount })}>
            <Button type="submit" variant="ghost" className="text-muted-foreground">
              {t("Delete RAPT readings")}
            </Button>
          </ActionForm>
        )}
      </div>
      {setup}
    </Card>
  );
}
