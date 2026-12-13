"use client";

import { FormEvent, useState } from "react";
import { AlertTriangle, FileWarning, Plus, Upload } from "lucide-react";
import { notifySuccess } from "@/lib/client-feedback";
import { formatISTDateTime } from "@/lib/time-format";

export type ComplaintRecord = { id: string; subject: string; category: string; description: string; status: string; priority: string; adminNote: string | null; createdAt: string; resolvedAt: string | null; serviceReference?: string | null; identityDocumentUrl?: string | null; user?: { id: string; name: string | null; email: string } };

export function ComplaintCenter({ complaints, currentName }: { complaints: ComplaintRecord[]; currentName: string | null }) {
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("ITEM");
  const [description, setDescription] = useState("");
  const [proposedName, setProposedName] = useState("");
  const [identityDocument, setIdentityDocument] = useState<File | null>(null);
  const [requestReference, setRequestReference] = useState("");
  const [manualNameEntry, setManualNameEntry] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const pending = complaints.filter((complaint) => !["RESOLVED", "REJECTED", "CLOSED"].includes(complaint.status)).length;
  const resolved = complaints.filter((complaint) => complaint.status === "RESOLVED").length;
  const high = complaints.filter((complaint) => !["RESOLVED", "REJECTED", "CLOSED"].includes(complaint.status) && (complaint.priority === "HIGH" || complaint.priority === "URGENT")).length;

  async function submitNameChange(file: File, enteredName = "") {
    setBusy(true);
    setFeedback("Uploading your ID securely and scanning it for the name...");
    setRequestReference("");
    try {
      const form = new FormData();
      form.set("proposedName", enteredName.trim());
      form.set("identityDocument", file, file.name);
      const response = await fetch("/api/profile/name-change", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 422) setManualNameEntry(true);
        throw new Error(result.error || "Name change request could not be submitted.");
      }
      const reference = `SR ${result.referenceNumber}`;
      setProposedName(result.request.proposedName || result.request.extractedName || "");
      setRequestReference(reference);
      setManualNameEntry(false);
      const emailStatus = result.email?.sent ? "sent" : result.email?.queued ? "queued for delivery" : "could not be delivered";
      const message = result.autoVerified
        ? `ID name verified and profile updated. The completion email is ${emailStatus}. Reference ${reference}.`
        : `ID scanned. Your name change is waiting for administrator review. A completion email will follow the review; the receipt email is ${emailStatus}. Reference ${reference}.`;
      setFeedback(message);
      notifySuccess(result.autoVerified ? "Name verified and profile updated." : "Name change sent for administrator review.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Name change request could not be submitted.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (category === "NAME_CHANGE") {
      if (!identityDocument) { setFeedback("Upload your identity document to start the name scan."); return; }
      if (requestReference) return;
      await submitNameChange(identityDocument, proposedName);
      return;
    }
    setBusy(true);
    setFeedback("");
    try {
      const response = await fetch("/api/complaints", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject, category, description }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Complaint could not be filed.");
      setFeedback("Complaint recorded. You can follow its status below.");
      notifySuccess("Complaint recorded. You can follow its status below.");
      window.location.reload();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Complaint could not be filed.");
    } finally {
      setBusy(false);
    }
  }

  function selectCategory(value: string) {
    setCategory(value);
    setFeedback("");
    setProposedName("");
    setIdentityDocument(null);
    setRequestReference("");
    setManualNameEntry(false);
  }

  return <section className="dashboard-panel dashboard-wide-panel" id="my-complaints">
    <div className="dashboard-panel-heading"><div><h2>Complaints &amp; case status</h2><p>Your complaints are private to your account and the admin team.</p></div><FileWarning size={16} color="#7967dc" /></div>
    <div className="complaint-stats"><div><span>Open / in review</span><strong>{pending}</strong></div><div><span>Resolved</span><strong>{resolved}</strong></div><div><span>High priority</span><strong>{high}</strong></div><div className="complaint-bars" aria-label="Complaint status chart"><i style={{ height: `${Math.max(8, complaints.length ? pending * 100 / complaints.length : 8)}%` }} /><i style={{ height: `${Math.max(8, complaints.length ? resolved * 100 / complaints.length : 8)}%` }} /><i className="priority" style={{ height: `${Math.max(8, complaints.length ? high * 100 / complaints.length : 8)}%` }} /></div></div>
    <form className={`complaint-form${category === "NAME_CHANGE" ? " name-change-form" : ""}`} onSubmit={(event) => void submit(event)}>
      <strong>File a complaint or request</strong>
      <label>Category<select value={category} onChange={(event) => selectCategory(event.target.value)}><option value="ITEM">Item report or claim</option><option value="NAME_CHANGE">Name change - ID verification</option><option value="ACCOUNT">Account or sign-in</option><option value="SAFETY">Safety concern</option><option value="DELIVERY">Collection or delivery</option><option value="OTHER">Other</option></select></label>
      {category === "NAME_CHANGE" ? <>
        <label>Current name<input value={currentName || ""} disabled readOnly /></label>
        <label>New name<input value={proposedName} onChange={(event) => setProposedName(event.target.value)} readOnly={!manualNameEntry || Boolean(requestReference)} placeholder={busy ? "Reading name from your document..." : "Filled after your ID is scanned"} maxLength={100} /></label>
        <label className="complaint-description name-change-upload">Identity document (PDF, JPG, PNG, or WebP)<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={busy || Boolean(requestReference)} onChange={(event) => { const file = event.target.files?.[0] ?? null; setIdentityDocument(file); setProposedName(""); setManualNameEntry(false); setRequestReference(""); setFeedback(""); if (file) void submitNameChange(file); }} /><small><Upload size={12} /> Selecting a document starts OCR immediately. The ID is stored encrypted for review.</small></label>
        {requestReference && <div className="name-change-reference" role="status"><strong>{requestReference}</strong><span>Follow this case from your account. Completion updates are sent to your registered email.</span></div>}
        {manualNameEntry && !requestReference && <button type="submit" className="button button-primary" disabled={busy || !identityDocument || proposedName.trim().length < 2}><Plus size={13} /> {busy ? "Scanning ID..." : "Submit name for admin review"}</button>}
        {!manualNameEntry && !requestReference && <p className="name-change-scan-note" aria-live="polite">{busy ? "Secure upload received. OCR is reading the name and creating your service reference..." : "Choose an ID document to start the secure name scan."}</p>}
      </> : <>
        <label>Subject<input required minLength={4} maxLength={120} value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Briefly describe the issue" /></label>
        <label className="complaint-description">Details<textarea required minLength={20} maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Share relevant details. Avoid passwords or full payment-card numbers." /></label>
        <button className="button button-primary" disabled={busy}><Plus size={13} /> {busy ? "Submitting..." : "Submit complaint"}</button>
      </>}
    </form>
    {feedback && <p className="account-feedback" role="status">{feedback}</p>}
    <div className="complaint-list">{complaints.map((complaint) => <article key={complaint.id}><div><strong>{complaint.subject}</strong><span>{complaint.category} · {formatISTDateTime(complaint.createdAt) + " IST"}</span>{complaint.adminNote && <small>Admin update: {complaint.adminNote}</small>}</div><span className={`status-badge ${complaint.status.toLowerCase()}`}>{complaint.status.replaceAll("_", " ")}{complaint.priority !== "NORMAL" ? ` · ${complaint.priority}` : ""}</span></article>)}{!complaints.length && <div className="empty-state"><AlertTriangle size={14} /> No complaints have been filed.</div>}</div>
  </section>;
}

export function AdminComplaintTable({ complaints, onSave, onDelete, busy }: { complaints: ComplaintRecord[]; onSave: (id: string, update: { status: string; priority: string; adminNote: string }) => void; onDelete?: (id: string) => void; busy: boolean }) {
  const [drafts, setDrafts] = useState<Record<string, { status: string; priority: string; adminNote: string }>>({});
  return <section className="dashboard-panel dashboard-wide-panel" id="admin-data">
    <div className="dashboard-panel-heading"><div><h2>All member complaints</h2><p>Review case notes, set priority, and close cases with a resolution or rejection.</p></div><FileWarning size={16} color="#7967dc" /></div>
    <div className="table-wrap"><table className="data-table"><thead><tr><th>Member / case</th><th>Details</th><th>Created</th><th>Workflow</th><th>Admin note</th><th>Action</th></tr></thead><tbody>
      {complaints.map((complaint) => {
        const draft = drafts[complaint.id] ?? { status: complaint.status, priority: complaint.priority, adminNote: complaint.adminNote || "" };
        const rejected = draft.status === "REJECTED";
        const closed = rejected || draft.status === "RESOLVED" || draft.status === "CLOSED";
        const updateDraft = (update: Partial<typeof draft>) => setDrafts((all) => ({ ...all, [complaint.id]: { ...draft, ...update } }));
        return <tr key={complaint.id}>
          <td className="table-primary">{complaint.user?.name || "Member"}<span className="table-secondary">{complaint.user?.email}</span><strong>{complaint.subject}</strong><span className="table-secondary">{complaint.serviceReference || complaint.category}</span></td>
          <td>{complaint.description}{complaint.identityDocumentUrl && <a className="map-link" href={complaint.identityDocumentUrl} target="_blank" rel="noreferrer">Open private ID proof</a>}</td>
          <td>{formatISTDateTime(complaint.createdAt) + " IST"}</td>
          <td><select aria-label="Complaint status" className="admin-status-select" value={draft.status} onChange={(event) => updateDraft({ status: event.target.value })}><option value="OPEN">Open</option><option value="IN_REVIEW">In review</option><option value="RESOLVED">Resolve &amp; close</option><option value="REJECTED">Reject &amp; close</option></select><select aria-label="Complaint priority" className="admin-status-select" value={draft.priority} onChange={(event) => updateDraft({ priority: event.target.value })}><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select></td>
          <td>{closed ? <div className={`complaint-terminal-note ${rejected ? "is-rejected" : "is-resolved"}`}><strong>{rejected ? "Rejected · closed" : "Resolved · closed"}</strong><span>{draft.adminNote || "No reply is required for a closed case."}</span></div> : <textarea className="admin-inline-textarea" value={draft.adminNote} onChange={(event) => updateDraft({ adminNote: event.target.value })} maxLength={2000} placeholder="Reply or update for the member" />}</td>
          <td><div className="complaint-admin-actions">{!closed && <button type="button" className="button button-danger small-action" disabled={busy} onClick={() => { const update = { ...draft, status: "REJECTED" }; setDrafts((all) => ({ ...all, [complaint.id]: update })); onSave(complaint.id, update); }}>Reject &amp; close</button>}<button type="button" className="button button-primary small-action" disabled={busy} onClick={() => onSave(complaint.id, draft)}>{rejected ? "Save rejection" : draft.status === "RESOLVED" ? "Save & close" : closed ? "Update status" : "Save reply"}</button>{onDelete && <button type="button" className="icon-button admin-delete" aria-label={`Delete complaint ${complaint.subject}`} onClick={() => onDelete(complaint.id)}><FileWarning size={13} /></button>}</div></td>
        </tr>;
      })}
      {!complaints.length && <tr><td colSpan={6}>No complaints have been filed.</td></tr>}
    </tbody></table></div>
  </section>;
}

