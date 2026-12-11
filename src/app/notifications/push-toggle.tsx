"use client";

import { Bell, BellOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { sendTestPush, subscribePush, unsubscribePush } from "./actions";

function base64UrlToBytes(s: string) {
  const b64 = (s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on";

/** Turns reminders on or off for this device (Web Push through the service worker in /sw.js). */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        // iPhone/iPad only get push in a web app added to the home screen.
        const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
        const standalone = window.matchMedia("(display-mode: standalone)").matches;
        setState(ios && !standalone ? "ios-install" : "unsupported");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const sub = await reg.pushManager.getSubscription();
      if (Notification.permission === "denied") setState("denied");
      else if (sub) {
        setState("on");
        // Keeps the server's copy (and its language) current.
        subscribePush(sub.toJSON()).catch(() => {});
      } else setState("off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function turnOn() {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) });
      await subscribePush(sub.toJSON());
      setState("on");
    } catch (e) {
      console.error(e);
      setMessage(t("Couldn't turn on reminders on this device."));
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setMessage(null);
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) {
        await unsubscribePush(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setMessage(null);
    try {
      const n = await sendTestPush();
      setMessage(n > 0 ? t("Test sent to {n} device(s).", { n }) : t("No device got it. Turn reminders off and on again."));
    } catch {
      setMessage(t("Couldn't send the test."));
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") return null;
  if (state === "unsupported") return <p className="text-sm text-muted-foreground">{t("This browser can't receive notifications.")}</p>;
  if (state === "ios-install")
    return <p className="text-sm text-muted-foreground">{t("On iPhone: tap Share → Add to Home Screen, open the app from there, then turn reminders on.")}</p>;
  if (state === "denied")
    return <p className="text-sm text-muted-foreground">{t("Notifications are blocked for this site. Allow them in the browser or phone settings.")}</p>;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {state === "on" ? (
          <>
            <span className="text-sm">🔔 {t("Reminders are on for this device")}</span>
            <Button variant="secondary" disabled={busy} onClick={test}>
              {t("Send a test")}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={turnOff}>
              <BellOff className="size-4" /> {t("Turn off")}
            </Button>
          </>
        ) : (
          <Button disabled={busy} onClick={turnOn}>
            <Bell className="size-4" /> {t("Turn on reminders")}
          </Button>
        )}
      </div>
      {message && <p className="text-sm text-muted-foreground">{message}</p>}
    </div>
  );
}
