"use client";

import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";

const STORAGE_KEY = "foundly-success-toast";
const POSITIVE = /\b(saved|sent|updated|downloaded|created|deleted|added|closed|resolved|approved|recorded|submitted|emailed|changed|verified|completed|published|successful|success|restored|removed|enabled|disabled|exported|copied|accepted|replied|claimed|matched|drafted|reviewed|delivered|registered|installed|paused|resumed|logged in|signed in|account is active)\b/i;
const NEGATIVE = /\b(could not|unable to|failed|failure|error|invalid|unavailable|expired|incorrect|denied|not found|not saved|not sent|not updated|did not succeed|try again|manual entry required)\b/i;

function clearSavedToast() {
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* Storage is optional. */ }
}

function successMessage(value: string) {
  const text = value.replace(/\b0 failed\b/gi, "").replace(/\s+/g, " ").trim();
  if (!text || text.length < 8 || text.length > 420 || NEGATIVE.test(text) || /\b[1-9]\d*\s+failed\b/i.test(text) || !POSITIVE.test(text)) return "";
  return text;
}

export function SuccessToast() {
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);

  useEffect(() => {
    const show = (message: string, persist = true) => {
      const clean = successMessage(message);
      if (!clean) return;
      setToast({ id: Date.now(), message: clean });
      if (persist) {
        try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ message: clean, createdAt: Date.now() })); }
        catch { /* Storage is optional; the in-page toast still works. */ }
      }
    };

    try {
      const pending = sessionStorage.getItem(STORAGE_KEY);
      if (pending) {
        sessionStorage.removeItem(STORAGE_KEY);
        const parsed = JSON.parse(pending) as { message?: unknown; createdAt?: unknown };
        if (typeof parsed.message === "string" && typeof parsed.createdAt === "number" && Date.now() - parsed.createdAt < 10_000) show(parsed.message, false);
      }
    } catch { /* Storage is optional; the in-page toast still works. */ }

    const announceNode = (node: Node) => {
      const element = node instanceof Element ? node : node.parentElement;
      if (!element || element.closest(".foundly-success-toast")) return;
      const statuses = new Set<HTMLElement>();
      const closest = element.closest<HTMLElement>("[role='status']");
      if (closest) statuses.add(closest);
      if (element instanceof HTMLElement && element.matches("[role='status']")) statuses.add(element);
      element.querySelectorAll<HTMLElement>("[role='status']").forEach((status) => statuses.add(status));
      statuses.forEach((status) => show(status.innerText || status.textContent || ""));
    };

    const observer = new MutationObserver((records) => records.forEach((record) => {
      if (record.type === "childList") record.addedNodes.forEach(announceNode);
      else announceNode(record.target);
    }));
    const onSuccess = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: unknown }>).detail;
      if (typeof detail?.message === "string") show(detail.message);
    };
    window.addEventListener("foundly:success", onSuccess);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => { observer.disconnect(); window.removeEventListener("foundly:success", onSuccess); };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast(null);
      clearSavedToast();
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  return <aside className="foundly-success-toast" role="alert" aria-live="polite" key={toast.id}>
    <CheckCircle2 size={22} aria-hidden="true" />
    <div><strong>Action completed</strong><span>{toast.message}</span></div>
    <button type="button" onClick={() => { setToast(null); clearSavedToast(); }}>OK</button>
  </aside>;
}
