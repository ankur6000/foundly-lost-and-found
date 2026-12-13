"use client";

import { useEffect } from "react";

/** Removes records created by the retired browser-only demo workspace once. */
export function ClearBrowserDemoData() {
  useEffect(() => {
    const marker = "foundly-live-data-cleanup-v1";
    try {
      if (localStorage.getItem(marker)) return;
      for (const storage of [localStorage, sessionStorage]) {
        for (const key of Object.keys(storage)) if (key.startsWith("foundly-")) storage.removeItem(key);
      }
      localStorage.setItem(marker, "done");
    } catch { /* Browser storage can be disabled; server records remain unaffected. */ }
    if (typeof indexedDB !== "undefined") {
      const request = indexedDB.deleteDatabase("foundly-local-v1");
      request.onerror = () => console.warn("Foundly could not remove the retired browser demo database.");
    }
  }, []);
  return null;
}
