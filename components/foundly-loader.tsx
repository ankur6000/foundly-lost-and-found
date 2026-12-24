"use client";

import { Database, LoaderCircle } from "lucide-react";

/** Stable brand placeholder for route transitions and dashboard data fetches. */
export function FoundlyLoader({ label = "Loading Foundly" }: { label?: string }) {
  return <main className="foundly-loader" role="status" aria-live="polite" aria-label={`${label}. Connecting to the database securely.`}>
    <div className="foundly-loader-mark">
      <span><Database size={28} strokeWidth={1.9} /></span>
      <i className="foundly-loader-orbit" />
      <i className="foundly-loader-signal" />
    </div>
    <strong>foundly</strong>
    <span>{label}</span>
    <small className="foundly-loader-connection"><LoaderCircle className="spin" size={13} /> Connecting to the database securely</small>
    <div className="foundly-loader-dots" aria-hidden="true"><i /><i /><i /></div>
  </main>;
}
