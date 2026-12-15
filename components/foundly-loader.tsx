"use client";

import { Footprints } from "lucide-react";

/** Stable brand placeholder for route transitions and dashboard data fetches. */
export function FoundlyLoader({ label = "Loading Foundly" }: { label?: string }) {
  return <main className="foundly-loader" role="status" aria-live="polite" aria-label={label}>
    <div className="foundly-loader-mark">
      <span><Footprints size={27} strokeWidth={2.1} /></span>
      <i className="foundly-loader-orbit" />
    </div>
    <strong>foundly</strong>
    <span>{label}</span>
    <div className="foundly-loader-dots" aria-hidden="true"><i /><i /><i /></div>
  </main>;
}
