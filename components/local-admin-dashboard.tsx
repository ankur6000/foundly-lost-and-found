"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, ArrowDownToLine, FileSearch, Footprints, LogOut, MapPin, RefreshCw, ShieldCheck, Trash2, Users } from "lucide-react";
import { deleteLocalDraft, listLocalDrafts, type LocalDraft } from "@/lib/local-first";
import { downloadLocalRegistrationPdf, type LocalRegistrationPayload } from "@/lib/local-registration-pdf";
import { flagForIso } from "@/lib/phone-countries";
import { formatISTDateTime } from "@/lib/time-format";

type DraftPayload = Record<string, unknown>;
type Draft = LocalDraft<DraftPayload>;

function asText(value: unknown) { return typeof value === "string" ? value : ""; }
function formatDate(value: string) { return `${formatISTDateTime(value, { dateStyle: "medium", timeStyle: "short" })} IST`; }

function LocalImage({ file, dataUrl, alt }: { file?: Blob; dataUrl?: string; alt: string }) {
  const [src, setSrc] = useState(dataUrl || "");
  useEffect(() => {
    if (dataUrl) { setSrc(dataUrl); return; }
    if (!file) { setSrc(""); return; }
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file, dataUrl]);
  return src ? <img className="local-admin-media" src={src} alt={alt} /> : <div className="local-admin-media-empty">No image saved</div>;
}

export function LocalAdminDashboard() {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"all" | "registration" | "item-report">("all");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { setDrafts(await listLocalDrafts() as Draft[]); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not read local browser records."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const visibleDrafts = useMemo(() => drafts.filter((draft) => tab === "all" || draft.kind === tab), [drafts, tab]);
  const registrations = drafts.filter((draft) => draft.kind === "registration").length;
  const reports = drafts.filter((draft) => draft.kind === "item-report").length;

  async function removeDraft(id: string) {
    if (!window.confirm("Delete this draft from this browser? This cannot be undone.")) return;
    await deleteLocalDraft(id);
    setDrafts((current) => current.filter((draft) => draft.id !== id));
  }

  async function clearAll() {
    if (!drafts.length || !window.confirm(`Permanently clear all ${drafts.length} locally saved draft(s) from this browser?`)) return;
    setBusy(true);
    try {
      await Promise.all(drafts.map((draft) => deleteLocalDraft(draft.id)));
      setDrafts([]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not clear local records."); }
    finally { setBusy(false); }
  }

  function exportLocalIndex() {
    const records = drafts.map((draft) => {
      const payload = draft.payload;
      if (draft.kind === "registration") return { id: draft.id, kind: draft.kind, createdAt: draft.createdAt, updatedAt: draft.updatedAt, values: payload.values };
      const { image: _image, ...fields } = payload;
      return { id: draft.id, kind: draft.kind, createdAt: draft.createdAt, updatedAt: draft.updatedAt, fields };
    });
    const url = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), source: "This browser only", records }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = `foundly-local-records-${new Date().toISOString().slice(0, 10)}.json`; link.click(); URL.revokeObjectURL(url);
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/admin/login"); router.refresh();
  }

  return <main className="local-admin-page">
    <header className="local-admin-topbar"><a className="local-admin-brand" href="/"><span><Footprints size={18} /></span>foundly</a><div className="local-admin-top-actions"><span className="local-admin-pill"><i /> Local browser mode</span><button type="button" className="button button-light small-action" onClick={() => void logout()}><LogOut size={13} /> Sign out</button></div></header>
    <div className="local-admin-content">
      <section className="local-admin-heading"><div><span className="section-kicker"><ShieldCheck size={13} /> PRIVATE LOCAL CONSOLE</span><h1>Browser records</h1><p>Review signup and lost/found drafts saved on this device before a database is connected.</p></div><div className="local-admin-actions"><button type="button" className="button button-light small-action" onClick={() => void refresh()} disabled={loading}><RefreshCw size={13} /> Refresh</button><button type="button" className="button button-light small-action" onClick={exportLocalIndex} disabled={!drafts.length}><ArrowDownToLine size={13} /> Export index</button><button type="button" className="button button-danger small-action" onClick={() => void clearAll()} disabled={!drafts.length || busy}><Trash2 size={13} /> Clear local data</button></div></section>

      <div className="local-admin-notice"><ShieldCheck size={16} /><div><strong>This data is stored in this browser only.</strong><span>It is not in the server or shared with other devices. Registration entries here are unfinished drafts, not active accounts. Report entries are unpublished drafts. Passwords are never stored.</span></div></div>

      <section className="local-admin-stats"><article><span><Users size={15} /> Signup drafts</span><strong>{registrations}</strong><small>Profile details and selected media</small></article><article><span><FileSearch size={15} /> Item report drafts</span><strong>{reports}</strong><small>Lost/found forms, photos, and locations</small></article><article><span><Activity size={15} /> Local storage</span><strong>IndexedDB</strong><small>Persists across refreshes on this browser</small></article></section>

      <section className="local-admin-panel"><div className="local-admin-panel-head"><div><h2>Saved records</h2><p>{loading ? "Reading this browser’s local store…" : `${visibleDrafts.length} draft${visibleDrafts.length === 1 ? "" : "s"} on this device`}</p></div><nav className="local-admin-filters" aria-label="Filter local records">{([ ["all", "All records"], ["registration", "Signups"], ["item-report", "Lost & found"] ] as const).map(([key, label]) => <button type="button" key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>)}</nav></div>
        {error && <p className="auth-error" role="alert">{error}</p>}
        {!loading && !visibleDrafts.length && <div className="local-admin-empty"><FileSearch size={22} /><strong>No saved records yet</strong><span>Signup and item-report drafts created on this browser will appear here.</span></div>}
        <div className="local-admin-records">{visibleDrafts.map((draft) => draft.kind === "registration" ? <LocalRegistrationCard key={draft.id} draft={draft} onDelete={() => void removeDraft(draft.id)} /> : <LocalReportCard key={draft.id} draft={draft} onDelete={() => void removeDraft(draft.id)} />)}</div>
      </section>
      <footer className="local-admin-footer">Local demo administrator · ID 001 <span>·</span> {formatDate(new Date().toISOString())}</footer>
    </div>
  </main>;
}

function LocalRegistrationCard({ draft, onDelete }: { draft: Draft; onDelete: () => void }) {
  const [pdfError, setPdfError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const payload = draft.payload;
  const values = (payload.values && typeof payload.values === "object" ? payload.values : {}) as Record<string, string>;
  const phoneCountry = values.phoneCountry || "IN";
  const avatar = payload.avatar instanceof Blob ? payload.avatar : undefined;
  const signature = payload.signatureUpload instanceof Blob ? payload.signatureUpload : undefined;
  const signatureDataUrl = asText(payload.signatureDataUrl);
  const address = [values.addressLine1, values.addressLine2, values.city, values.region, values.postalCode, values.country].filter(Boolean).join(", ");
  async function downloadPdf() {
    setDownloading(true); setPdfError("");
    try { await downloadLocalRegistrationPdf(draft as LocalDraft<LocalRegistrationPayload>); }
    catch (cause) { setPdfError(cause instanceof Error ? cause.message : "Could not prepare this registration PDF."); }
    finally { setDownloading(false); }
  }
  return <article className="local-admin-record">
    <header><div><span className="local-admin-record-kind signup">SIGNUP DRAFT - NOT AN ACCOUNT</span><h3>{values.name || "Name not entered"}</h3><p>{values.email || "Email not entered"}</p></div><div className="local-admin-actions">
      <button className="button button-light small-action" type="button" disabled={downloading} onClick={() => void downloadPdf()}><ArrowDownToLine size={12} /> {downloading ? "Preparing PDF..." : "Download PDF"}</button>
      <button className="button button-danger small-action" type="button" onClick={onDelete}><Trash2 size={12} /> Delete</button>
    </div></header>
    {pdfError && <p className="account-feedback" role="alert">{pdfError}</p>}
    <div className="local-admin-record-body"><div className="local-admin-detail-list"><span><b>Phone</b>{flagForIso(phoneCountry)} {values.phone || "Not entered"}</span><span><b>Address</b>{address || "Not provided"}</span><span><b>Coordinates</b>{values.latitude && values.longitude ? `${values.latitude}, ${values.longitude}` : "Not provided"}</span><span><b>Saved</b>{formatDate(draft.updatedAt)}</span></div><div className="local-admin-media-grid"><section><small>Profile photo</small><LocalImage file={avatar} alt="Locally saved profile" /></section><section><small>Signature</small><LocalImage file={signature} dataUrl={signatureDataUrl} alt="Locally saved signature" /></section></div></div>
  </article>;
}

function LocalReportCard({ draft, onDelete }: { draft: Draft; onDelete: () => void }) {
  const item = draft.payload;
  const coordinates = item.coordinates && typeof item.coordinates === "object" ? item.coordinates as { latitude?: number; longitude?: number } : null;
  const image = item.image instanceof Blob ? item.image : undefined;
  const kind = asText(item.type).toUpperCase() === "FOUND" ? "FOUND" : "LOST";
  return <article className="local-admin-record"><header><div><span className={`local-admin-record-kind ${kind.toLowerCase()}`}>{kind} ITEM DRAFT · NOT PUBLISHED</span><h3>{asText(item.title) || "Untitled item"}</h3><p>{asText(item.category) || "Category not selected"} · saved {formatDate(draft.updatedAt)}</p></div><button className="button button-danger small-action" type="button" onClick={onDelete}><Trash2 size={12} /> Delete</button></header><div className="local-admin-record-body"><div className="local-admin-detail-list"><span><b>Description</b>{asText(item.description) || "Not entered"}</span><span><b>Brand / model</b>{[asText(item.brand), asText(item.modelNumber)].filter(Boolean).join(" · ") || "Not entered"}</span><span><b>Color / serial</b>{[asText(item.color), asText(item.serialNumber)].filter(Boolean).join(" · ") || "Not entered"}</span><span><b>Private ownership hints</b>{asText(item.privateHints) || "Not entered"}</span><span><b>Location</b>{asText(item.location) || "Not entered"}{coordinates?.latitude != null && coordinates.longitude != null ? <small><MapPin size={11} /> {coordinates.latitude}, {coordinates.longitude}</small> : null}</span><span><b>Event date</b>{asText(item.eventDate) || "Not entered"}</span></div><div className="local-admin-media-grid single"><section><small>Original item photo · private local copy</small><LocalImage file={image} alt="Locally saved item photo" /></section></div></div></article>;
}
