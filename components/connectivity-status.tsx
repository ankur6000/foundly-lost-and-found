"use client";

import { useEffect, useId, useState } from "react";
import { LoaderCircle, Wifi, WifiOff } from "lucide-react";
import { formatISTTime } from "@/lib/time-format";

type State = "checking" | "offline" | "app-offline" | "database-offline" | "connected";
type DatabaseIssue = "missing-config" | "bad-credentials" | "tls-handshake" | "schema" | "unavailable" | "unknown" | null;
type SpeedSource = "measured" | "unavailable" | null;
type NetworkInformationLike = EventTarget & { downlink?: number; rtt?: number; effectiveType?: string };

// The browser's downlink value is only a rough, often stale hint. Use it to size
// the next probe, never as the speed shown to the member.
function probeSizingHint() {
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  return typeof connection?.downlink === "number" && Number.isFinite(connection.downlink) && connection.downlink > 0
    ? connection.downlink
    : null;
}

async function measureDownloadMbps(expectedMbps: number) {
  // Tiny fixed probes finish from network buffers and report inaccurate speed.
  // Adapt the payload to the previous sample and target ~350ms of transfer.
  const bytesToDownload = Math.max(8_192, Math.min(524_288, Math.round(expectedMbps * 125_000 * 0.35)));
  const response = await fetch(`https://speed.cloudflare.com/__down?bytes=${bytesToDownload}&foundly=${Date.now()}`, {
    cache: "no-store",
    mode: "cors",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error("Speed check unavailable");
  const bodyStarted = performance.now();
  const body = await response.arrayBuffer();
  const seconds = Math.max((performance.now() - bodyStarted) / 1000, 0.001);
  if (body.byteLength < Math.min(bytesToDownload * 0.8, 6_000)) throw new Error("Speed check returned too little data");
  return (body.byteLength * 8) / seconds / 1_000_000;
}

function formatSpeed(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "Measuring speed...";
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)} Gbps`;
  return `${value.toFixed(1)} Mbps`;
}

export function ConnectivityStatus({ compact = false }: { compact?: boolean }) {
  const gradientId = `foundly-speed-${useId().replace(/:/g, "")}`;
  const [state, setState] = useState<State>("checking");
  const [browserOnline, setBrowserOnline] = useState<boolean | null>(null);
  const [speed, setSpeed] = useState<number | null>(null);
  const [speedSource, setSpeedSource] = useState<SpeedSource>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [databaseIssue, setDatabaseIssue] = useState<DatabaseIssue>(null);
  const [speedCheckedAt, setSpeedCheckedAt] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let speedCheckInFlight = false;
    let serverCheckInFlight = false;
    let latestMeasuredMbps: number | null = null;
    let smoothedMbps: number | null = null;
    const refreshServer = async () => {
      if (serverCheckInFlight) return;
      serverCheckInFlight = true;
      if (!navigator.onLine) { if (active) setState("offline"); serverCheckInFlight = false; return; }
      const started = performance.now();
      try {
        // Atlas can take up to 10 seconds to report a server-selection timeout.
        // Wait long enough to distinguish a slow database from an unavailable app.
        const response = await fetch("/api/connectivity", { cache: "no-store", signal: AbortSignal.timeout(15_000) });
        if (!response.ok) throw new Error("Status unavailable");
        const status = await response.json() as { appConnected?: boolean; databaseConnected?: boolean; databaseIssue?: DatabaseIssue };
        if (active) {
          setState(status.appConnected === false ? "app-offline" : status.databaseConnected ? "connected" : "database-offline");
          setDatabaseIssue(status.databaseConnected || status.appConnected === false ? null : status.databaseIssue ?? "unknown");
          setLatency(Math.max(1, Math.round(performance.now() - started)));
        }
      } catch {
        if (active) setState("app-offline");
      } finally {
        serverCheckInFlight = false;
      }
    };
    const refreshSpeed = async () => {
      if (!navigator.onLine || document.visibilityState !== "visible" || speedCheckInFlight) return;
      speedCheckInFlight = true;
      try {
        // Cap the first payload size so an overstated browser hint cannot make
        // the initial measurement hang on a slow connection.
        const expectedMbps = latestMeasuredMbps ?? Math.min(probeSizingHint() ?? 0.25, 0.5);
        const result = await measureDownloadMbps(expectedMbps);
        if (active && navigator.onLine) {
          latestMeasuredMbps = result;
          // Smooth short radio/network bursts while keeping the reading based
          // on real transferred bytes rather than a stale browser estimate.
          smoothedMbps = smoothedMbps === null ? result : smoothedMbps * 0.35 + result * 0.65;
          setSpeed(smoothedMbps);
          setSpeedSource("measured");
          setSpeedCheckedAt(Date.now());
        }
      } catch {
        // Keep the last successful probe visible during transient failures.
        // The browser's downlink estimate is never shown as measured speed.
        if (active && navigator.onLine && latestMeasuredMbps === null) setSpeedSource("unavailable");
      } finally {
        speedCheckInFlight = false;
      }
    };
    const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
    const updateLiveReading = () => {
      setBrowserOnline(navigator.onLine);
      if (!navigator.onLine) {
        setState("offline");
        latestMeasuredMbps = null;
        smoothedMbps = null;
        setSpeed(null);
        setSpeedSource(null);
      }
    };
    const online = () => { updateLiveReading(); void refreshServer(); void refreshSpeed(); };
    const offline = () => updateLiveReading();
    const connectionChanged = () => updateLiveReading();
    const visible = () => { if (document.visibilityState === "visible") { updateLiveReading(); void refreshServer(); void refreshSpeed(); } };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visible);
    connection?.addEventListener("change", connectionChanged);
    updateLiveReading();
    void refreshServer();
    // Compact meters (login, signup, and confirmation pages) used to skip the
    // download probe entirely, leaving their label stuck on "Measuring speed…".
    void refreshSpeed();
    const liveTimer = window.setInterval(updateLiveReading, 1_000);
    const serverTimer = window.setInterval(() => void refreshServer(), 15_000);
    // Keep small auth-page probes light; full dashboard meters keep the live
    // one-second cadence while the in-flight guard prevents overlapping tests.
    const speedTimer = window.setInterval(() => void refreshSpeed(), compact ? 5_000 : 1_000);
    return () => {
      active = false;
      window.clearInterval(liveTimer);
      window.clearInterval(serverTimer);
      window.clearInterval(speedTimer);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", visible);
      connection?.removeEventListener("change", connectionChanged);
    };
  }, []);

  const currentSpeed = speed;
  const currentSource = speedSource;
  const speedLabel = currentSpeed === null && currentSource === "unavailable" ? "Speed unavailable" : formatSpeed(currentSpeed);
  const signalQuality = browserOnline === false ? "poor" : currentSpeed === null ? "unknown" : currentSpeed < 5 ? "poor" : currentSpeed < 25 ? "good" : "excellent";
  const signalColor = signalQuality === "poor" ? "#cf3844" : signalQuality === "good" ? "#d5a316" : signalQuality === "excellent" ? "#2a9a57" : "#858391";
  // Non-linear scale gives low and everyday speeds visible needle travel.
  const gaugePercent = currentSpeed === null ? 0 : Math.min(1, 0.035 + 0.965 * Math.sqrt(Math.min(currentSpeed, 100) / 100));
  const needleAngle = -90 + gaugePercent * 180;
  const stateLabel: Record<State, string> = {
    checking: "Checking service",
    offline: "Device offline",
    "app-offline": "Foundly app server unavailable",
    "database-offline": "Foundly app online; MongoDB Atlas unavailable",
    connected: "Foundly app and database online",
  };
  const tone = state === "connected" ? "connected" : state === "checking" ? "checking" : "offline";
  const speedDescription = currentSource === "measured" ? "Measured download" : currentSource === "unavailable" ? "Speed test unavailable" : "Download speed pending";
  const databaseLabel: Record<Exclude<DatabaseIssue, null>, string> = {
    "missing-config": "MongoDB configuration missing",
    "bad-credentials": "MongoDB credentials rejected",
    "tls-handshake": "Atlas secure connection failed",
    schema: "MongoDB schema needs update",
    unavailable: "MongoDB Atlas unavailable",
    unknown: "MongoDB Atlas unavailable",
  };
  const visibleStatus = browserOnline === false ? "Internet offline" : state === "connected" ? "Internet + Foundly online" : state === "database-offline" ? databaseLabel[databaseIssue ?? "unknown"] : state === "app-offline" ? "Internet online | Foundly app unavailable" : state === "offline" ? "Internet offline" : "Checking connection";
  const visibleSource = currentSource === "measured" ? "measured" : currentSource === "unavailable" ? "retrying measurement" : "measuring";
  const tooltip = `Signal quality: ${signalQuality}. ${databaseIssue ? databaseLabel[databaseIssue] : stateLabel[state]}. ${formatSpeed(currentSpeed)} (${speedDescription.toLowerCase()}${currentSource === "measured" ? " to the Cloudflare speed test edge" : ""}).${speedCheckedAt === null ? " No completed speed probe yet." : ` Speed probe at ${formatISTTime(speedCheckedAt)} IST.`}${latency === null ? "" : ` App response ${latency} ms.`}`;

  return <div className={`connectivity-status ${tone} ${signalQuality}${compact ? " compact" : ""}`} role="group" aria-label="Current connectivity status" title={tooltip}>
    <svg className="connectivity-gauge" viewBox="0 0 92 52" aria-hidden="true">
      <defs><linearGradient id={gradientId} x1="0" x2="1"><stop offset="0%" stopColor="#e36f72" /><stop offset="52%" stopColor="#e8b94d" /><stop offset="100%" stopColor="#68b783" /></linearGradient></defs>
      <path d="M 4 44 A 42 42 0 0 1 88 44" fill="none" stroke="#eeedf3" strokeWidth="7" strokeLinecap="round" />
      <path d="M 4 44 A 42 42 0 0 1 88 44" fill="none" stroke={`url(#${gradientId})`} strokeWidth="5" strokeLinecap="round" />
      {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
        const angle = Math.PI - tick * Math.PI;
        const x1 = 46 + 34 * Math.cos(angle); const y1 = 44 - 34 * Math.sin(angle);
        const x2 = 46 + 38 * Math.cos(angle); const y2 = 44 - 38 * Math.sin(angle);
        return <line key={tick} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#aaa7b9" strokeWidth="1" />;
      })}
      <line className="connectivity-needle" x1="46" y1="44" x2="46" y2="10" style={{ transform: `rotate(${needleAngle}deg)` }} stroke="#38354b" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="46" cy="44" r="3.4" fill="#6b50e8" />
    </svg>
    <span className="connectivity-copy">
      <strong>{speedLabel}</strong>
      <small>{state === "checking" ? <LoaderCircle className="spin" size={10} /> : browserOnline === false ? <WifiOff color={signalColor} stroke={signalColor} size={12} /> : <Wifi color={signalColor} stroke={signalColor} size={12} />} {visibleStatus} · {visibleSource}</small>
      {!compact && latency !== null && <small>Foundly response · {latency} ms</small>}
      {!compact && speedCheckedAt !== null && <small>Speed sampled {formatISTTime(speedCheckedAt)} IST</small>}
    </span>
  </div>;
}
