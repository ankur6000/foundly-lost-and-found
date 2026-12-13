"use client";

import { useEffect, useState } from "react";
import { Activity, BatteryCharging, Clock3, Server } from "lucide-react";
import { formatISTDate, formatISTTime } from "@/lib/time-format";

type Heartbeat = { id?: string; status: string; uptimeSeconds: number; memoryUsedMb: number; downtimeSeconds: number; recordedAt: string };

export function DigitalClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const timer = window.setInterval(() => setNow(new Date()), 1000); return () => window.clearInterval(timer); }, []);
  return <span className="digital-clock" title="India Standard Time (IST)"><Clock3 size={13} />{now ? formatISTTime(now, { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "--:--:--"}<small>{now ? formatISTDate(now, { weekday: "short", month: "short", day: "numeric" }) : ""} · IST</small></span>;
}

function duration(seconds: number) {
  const days = Math.floor(seconds / 86400); const hours = Math.floor(seconds % 86400 / 3600); const minutes = Math.floor(seconds % 3600 / 60);
  return `${days ? `${days}d ` : ""}${hours}h ${minutes}m`;
}

export function ServerHealthChart({ initial }: { initial: Heartbeat[] }) {
  const [points, setPoints] = useState<Heartbeat[]>(initial.slice(-24));
  const [status, setStatus] = useState("CONNECTING");
  const [uptime, setUptime] = useState(0);
  const [memory, setMemory] = useState(0);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    async function poll() {
      if (document.visibilityState === "hidden") return;
      try {
        const response = await fetch("/api/admin/health", { cache: "no-store" });
        const data = await response.json(); if (!response.ok) throw new Error(data.error || "Server health unavailable.");
        if (!active) return;
        setStatus(data.status); setUptime(data.uptimeSeconds); setMemory(data.memoryUsedMb); setMessage(data.lastRecordedDowntimeSeconds ? `Recorded ${Math.round(data.lastRecordedDowntimeSeconds / 60)} minute(s) of downtime.` : "");
        setPoints((current) => [...current, { status: data.status, uptimeSeconds: data.uptimeSeconds, memoryUsedMb: data.memoryUsedMb, downtimeSeconds: data.lastRecordedDowntimeSeconds || 0, recordedAt: new Date().toISOString() }].slice(-24));
      } catch (error) {
        if (!active) return;
        setStatus("UNREACHABLE"); setPoints((current) => [...current, { status: "UNREACHABLE", uptimeSeconds: 0, memoryUsedMb: 0, downtimeSeconds: 0, recordedAt: new Date().toISOString() }].slice(-24));
        setMessage(error instanceof Error ? error.message : "Health check failed.");
      }
    }
    void poll(); const timer = window.setInterval(() => void poll(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  return <section className="dashboard-panel system-health-panel"><div className="dashboard-panel-heading"><div><h2>Server availability</h2><p>Live health sample every five seconds · one-minute history stored while this panel is in use</p></div><Server size={16} color="#7967dc" /></div><div className="system-health-metrics"><div><span>Current status</span><strong className={status === "UP" || status === "LOCAL" ? "healthy" : "unhealthy"}>{status}</strong></div><div><span>Process uptime</span><strong>{duration(uptime)}</strong></div><div><span>Memory in use</span><strong>{memory} MB</strong></div></div><div className="heartbeat-chart" role="img" aria-label="Server availability samples for the current admin session">{points.map((point, index) => <i key={`${point.recordedAt}-${index}`} className={point.status === "UNREACHABLE" ? "down" : "up"} title={`${formatISTTime(point.recordedAt)} IST · ${point.status}`} />)}</div><div className="heartbeat-axis"><span>Older</span><span>Each bar is a five-second live sample</span><span>Now</span></div>{message && <p className="account-feedback" role="status">{message}</p>}</section>;
}

export function DeviceBatteryCard({ admin = false }: { admin?: boolean }) {
  const [level, setLevel] = useState<number | null>(null);
  const [charging, setCharging] = useState(false);
  const [batterySupported, setBatterySupported] = useState<boolean | null>(null);
  useEffect(() => {
    const batteryApi = (navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean; addEventListener: (name: string, callback: () => void) => void; removeEventListener: (name: string, callback: () => void) => void }> }).getBattery;
    if (!batteryApi) { setBatterySupported(false); return; }
    let active = true;
    let battery: Awaited<ReturnType<NonNullable<typeof batteryApi>>> | null = null;
    const update = () => { if (active && battery) { setLevel(Math.round(battery.level * 100)); setCharging(battery.charging); } };
    void batteryApi.call(navigator).then((value) => { if (!active) return; battery = value; setBatterySupported(true); update(); value.addEventListener("levelchange", update); value.addEventListener("chargingchange", update); }).catch(() => { if (active) { setLevel(null); setBatterySupported(false); } });
    return () => { active = false; if (battery) { battery.removeEventListener("levelchange", update); battery.removeEventListener("chargingchange", update); } };
  }, []);
  const batteryBand = level === null ? "unknown" : level <= 25 ? "red" : level <= 90 ? "yellow" : "green";
  const visualLevel = level ?? 58;
  const chargeLabel = batterySupported === false ? "Battery unavailable" : batterySupported === null ? "Checking battery" : charging ? "Charging" : level !== null && level <= 25 ? "Low charge" : "On battery";
  const chargeDetail = charging ? "Power connected" : batterySupported === false ? "This browser hides device charge" : batterySupported === null ? "Reading device status" : "Power disconnected";
  return <section className="dashboard-panel battery-panel"><div className="dashboard-panel-heading"><div><h2>{admin ? "Admin device battery" : "Your device battery"}</h2><p>Charge is read only when this browser exposes its battery API.</p></div><BatteryCharging className={charging ? "battery-power-icon is-connected" : "battery-power-icon"} size={16} aria-label={charging ? "Connected to power" : "Not charging"} /></div><div className="battery-display"><div className={`battery-bottle ${batteryBand}`} aria-label={level === null ? "Animated battery preview; device charge unavailable" : `Device battery ${level} percent${charging ? ", power connected" : ""}`}><span className="battery-liquid" style={{ height: `${visualLevel}%` }}><i className="battery-wave battery-wave-back" aria-hidden="true" /><i className="battery-wave battery-wave-front" aria-hidden="true" /></span><b>{level === null ? "--" : `${level}%`}</b></div><div className="battery-status-copy"><strong>{chargeLabel}</strong><small className={charging ? "battery-connected" : ""}><i aria-hidden="true" />{chargeDetail}</small></div></div></section>;
}
export function AdminLiveSystems({ initial }: { initial: Heartbeat[] }) {
  return <div className="system-live-grid"><ServerHealthChart initial={initial} /><DeviceBatteryCard admin /></div>;
}

export function AdminResponseChart({ points }: { points: { month: string; count: number }[] }) {
  const max = Math.max(1, ...points.map((point) => point.count));
  return <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><h2>Admin email responses</h2><p>Support replies recorded over the last six months</p></div><Activity size={15} color="#7967dc" /></div><div className="pending-recovery-chart">{points.map((point) => <div className="pending-recovery-bar" key={point.month}><span>{point.count}</span><div><i style={{ height: `${Math.max(4, point.count * 100 / max)}%` }} /></div><small>{point.month}</small></div>)}</div></section>;
}
