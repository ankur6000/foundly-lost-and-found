"use client";

import { useEffect, useRef, useState } from "react";

export type PostalAddress = { city: string; region: string; country: string; postalCode: string };
export type PostalLookupState = "idle" | "looking" | "found" | "manual";

/** Auto-resolve city, state/region, and country after a postal code is entered. */
export function usePostalCodeLookup(
  postalCode: string,
  country: string,
  onResolved: (address: PostalAddress) => void,
) {
  const [state, setState] = useState<PostalLookupState>("idle");
  const applyAddress = useRef(onResolved);
  const resolvedFor = useRef<{ code: string; country: string } | null>(null);
  applyAddress.current = onResolved;
  const code = postalCode.trim().replace(/\s+/g, " ");

  useEffect(() => {
    const compactCode = code.replace(/\s/g, "");
    const isIndia = /^(?:india|in)$/i.test(country.trim());
    // Indian PIN codes have six digits. Do not show lookup errors for the
    // partial values typed while the member is still entering the PIN.
    if (compactCode.length < 3 || (isIndia && !/^\d{6}$/.test(compactCode))) {
      setState("idle");
      return;
    }
    if (resolvedFor.current?.code === code && resolvedFor.current.country.toLowerCase() === country.trim().toLowerCase()) {
      setState("found");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setState("looking");
      try {
        const query = new URLSearchParams({ postalCode: code, country: country.trim() });
        const response = await fetch(`/api/geocode/postal-code?${query}`, { cache: "no-store", signal: controller.signal });
        const result = await response.json() as PostalAddress & { error?: string };
        if (!response.ok || !result.city) throw new Error(result.error || "Postal code could not be resolved.");
        if (controller.signal.aborted) return;
        resolvedFor.current = { code, country: result.country };
        applyAddress.current(result);
        setState("found");
      } catch {
        if (!controller.signal.aborted) setState("manual");
      }
    }, 650);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [code, country]);

  return state;
}

export function postalLookupMessage(state: PostalLookupState) {
  if (state === "looking") return "Checking postal code...";
  if (state === "found") return "Postal locality, state, and country found. Verify street details separately.";
  if (state === "manual") return "Postal code not found. Enter the location details manually.";
  return "";
}
