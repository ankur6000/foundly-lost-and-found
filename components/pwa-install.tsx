"use client";

import { useEffect, useState } from "react";
import { Download, Smartphone } from "lucide-react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

export function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const isLocalDevelopment = process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
    if (isLocalDevelopment) {
      // A production service worker can hold stale Next.js chunks during dev
      // reloads. Keep the localhost development session network-only.
      void navigator.serviceWorker.getRegistrations().then((registrations) => Promise.all(registrations.map((registration) => registration.unregister()))).catch(() => undefined);
      return;
    }
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  return null;
}

export function InstallAppPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const appleTouch = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setIos(appleTouch && !("standalone" in navigator && (navigator as Navigator & { standalone?: boolean }).standalone));
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);
    const onPrompt = (event: Event) => { event.preventDefault(); setInstallEvent(event as InstallEvent); };
    const onInstalled = () => { setInstalled(true); setInstallEvent(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  if (installed) return null;
  if (!installEvent && !ios) return null;
  return <section className="dashboard-panel install-app-panel"><div className="install-app-copy"><span className="install-app-icon"><Smartphone size={16} /></span><div><strong>Take Foundly with you</strong><p>Add the app to your home screen for quick access to reports and delivery updates.</p></div></div><div className="install-app-actions">{installEvent ? <button className="button button-primary small-action" onClick={async () => { await installEvent.prompt(); await installEvent.userChoice; setInstallEvent(null); }}><Download size={13} /> Add to home screen</button> : <button className="button button-light small-action" onClick={() => setHelp((value) => !value)}>How to install on iPad / iPhone</button>}{help && <p className="install-app-help">In Safari, tap Share, then choose <b>Add to Home Screen</b>.</p>}</div></section>;
}
