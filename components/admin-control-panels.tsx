"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownToLine, Check, Clock3, Mail, Pencil, Plus, Send, Shield, ShieldCheck, Trash2, UserRound, X } from "lucide-react";
import { notifySuccess } from "@/lib/client-feedback";
import { postalLookupMessage, usePostalCodeLookup } from "@/components/use-postal-code-lookup";
import { formatISTDate, formatISTDateTime } from "@/lib/time-format";

type Member = { id: string; name: string | null; email: string; phone: string | null; role: string; accountStatus: string; createdAt: string; addressLine1: string | null; addressLine2: string | null; city: string | null; region: string | null; postalCode: string | null; country: string | null; latitude: number | null; longitude: number | null; riskScore: number; riskBand: string; passwordExpired: boolean; inactivityDays: number; overdueReplies: number };
type NameRequest = { id: string; userId: string; currentName: string; proposedName: string; extractedName: string | null; documentMime: string; status: string; createdAt: string; user: { name: string | null; email: string } };
type Thread = { id: string; userId: string; subject: string; status: string; requireReply: boolean; replyDueAt: string | null; replyRemindersSent: number; highPriority: boolean; adminReplyDueAt: string | null; adminReplyOverdueAt: string | null; lastMessageAt: string; user: { id: string; name: string | null; email: string; accountStatus: string }; messages: { id: string; isAdmin: boolean; body: string; createdAt: string; sender: { name: string | null; email: string } }[] };
type RiskEvent = { id: string; title: string; details: string; category: string; deduction: number; createdAt: string; resolvedAt: string | null; resolutionNote: string | null };

async function jsonResult(response: Response) { const result = await response.json().catch(() => ({})); if (!response.ok) throw new Error(result.error || "Action could not be completed."); return result; }

export function AdminMemberActions({ member }: { member: Member }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [events, setEvents] = useState<RiskEvent[]>([]);
  const [fields, setFields] = useState({ name: member.name || "", email: member.email, phone: member.phone || "", addressLine1: member.addressLine1 || "", addressLine2: member.addressLine2 || "", city: member.city || "", region: member.region || "", postalCode: member.postalCode || "", country: member.country || "", accountStatus: member.accountStatus, role: member.role, requirePasswordChange: false });
  const [risk, setRisk] = useState({ title: "", details: "", deduction: "15" });
  const postalLookupState = usePostalCodeLookup(fields.postalCode, fields.country, (address) => setFields((current) => ({ ...current, city: address.city, region: address.region, country: address.country })));

  useEffect(() => {
    if (!open) return;
    void fetch(`/api/admin/users/${member.id}/risk-events`, { cache: "no-store" }).then(jsonResult).then((data) => setEvents(data.events)).catch(() => setEvents([]));
  }, [open, member.id]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const result = await jsonResult(await fetch(`/api/admin/users/${member.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...fields, requirePasswordChange: fields.requirePasswordChange }) }));
      const email = result.email as { sent?: number; failed?: number; queued?: number } | undefined;
      const success = `Member updated. Email: ${email?.sent ?? 0} sent, ${email?.failed ?? 0} failed, ${email?.queued ?? 0} queued.`;
      setMessage(success); notifySuccess(success);
      window.location.reload();
    }
    catch (error) { setMessage(error instanceof Error ? error.message : "Member could not be updated."); }
    finally { setBusy(false); }
  }
  async function addRisk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try { await jsonResult(await fetch(`/api/admin/users/${member.id}/risk-events`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...risk, deduction: Number(risk.deduction) }) })); notifySuccess("Risk flag saved to the member account."); window.location.reload(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Risk flag could not be saved."); }
    finally { setBusy(false); }
  }
  async function resolveEvent(eventId: string) {
    const resolutionNote = window.prompt("Record why this risk event is resolved:"); if (!resolutionNote?.trim()) return;
    setBusy(true); setMessage("");
    try { await jsonResult(await fetch(`/api/admin/users/${member.id}/risk-events/${eventId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resolutionNote }) })); notifySuccess("Risk alert resolution recorded."); window.location.reload(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Risk event could not be resolved."); }
    finally { setBusy(false); }
  }
  async function deleteMember() {
    if (!window.confirm(`Delete ${member.name || member.email} and their associated profile, reports, claims, and conversations?`)) return;
    setBusy(true);
    try {
      const result = await jsonResult(await fetch(`/api/admin/users/${member.id}`, { method: "DELETE" }));
      const email = result.email as { sent?: number; failed?: number; queued?: number } | undefined;
      const success = `Member deleted. Email: ${email?.sent ?? 0} sent, ${email?.failed ?? 0} failed, ${email?.queued ?? 0} queued.`;
      setMessage(success); notifySuccess(success);
      window.location.reload();
    }
    catch (error) { setMessage(error instanceof Error ? error.message : "Member could not be deleted."); setBusy(false); }
  }

  return <>
    <button type="button" className="button button-light small-action" onClick={() => setOpen(true)}><Pencil size={11} /> Manage</button>
    {open && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setOpen(false); }}><section className="upload-dialog admin-member-dialog" role="dialog" aria-modal="true" aria-labelledby={`member-manage-${member.id}`}>
      <div className="dialog-head"><div><h2 id={`member-manage-${member.id}`}>Member control center</h2><p>{member.email} · {member.riskScore}% account health</p></div><button className="icon-button" onClick={() => setOpen(false)} aria-label="Close member controls"><X size={16} /></button></div>
      <div className="dialog-content"><form className="admin-edit-grid" onSubmit={save}>
        {(["name", "email", "phone", "addressLine1", "addressLine2", "city", "region", "postalCode", "country"] as const).map((key) => <label key={key}>{({ name: "Name", email: "Email", phone: "Phone", addressLine1: "Address line 1", addressLine2: "Apartment or unit", city: "City", region: "State / region", postalCode: "Postal code", country: "Country" } as Record<string, string>)[key]}<input value={fields[key]} type={key === "email" ? "email" : "text"} onChange={(event) => setFields((state) => ({ ...state, [key]: event.target.value }))} />{key === "postalCode" && postalLookupMessage(postalLookupState) && <small className={`postal-lookup-note ${postalLookupState}`}>{postalLookupMessage(postalLookupState)}</small>}</label>)}
        <label>Account state<select value={fields.accountStatus} onChange={(event) => setFields((state) => ({ ...state, accountStatus: event.target.value }))}><option value="ACTIVE">Active / unblock</option><option value="HOLD">Hold</option><option value="FROZEN">Freeze</option><option value="BLOCKED">Block</option></select></label>
        <label>Access role<select value={fields.role} onChange={(event) => setFields((state) => ({ ...state, role: event.target.value }))}><option value="USER">Member</option><option value="ADMIN">Administrator · full console access</option></select><small className="admin-role-help">Promote a registered MongoDB member here. Only an administrator can change roles; each change is written to the audit log.</small></label>
        <label className="admin-force-password-toggle"><input type="checkbox" role="switch" aria-label="Require password refresh at next sign-in" aria-checked={fields.requirePasswordChange} checked={fields.requirePasswordChange} onChange={(event) => setFields((state) => ({ ...state, requirePasswordChange: event.target.checked }))} /><span className="admin-password-switch-track" aria-hidden="true"><i /></span><span className="admin-force-password-copy"><strong>Require password refresh at next sign-in</strong><small>{fields.requirePasswordChange ? "Enabled · member will update password at next sign-in" : "Disabled · member keeps their current password"}</small></span><b className={fields.requirePasswordChange ? "is-enabled" : ""}>{fields.requirePasswordChange ? "ON" : "OFF"}</b></label>
        <button className="button button-primary" disabled={busy}><Check size={13} /> Save member record</button>
      </form>
      <form className="admin-risk-form" onSubmit={addRisk}><strong><AlertTriangle size={13} /> Add a risk flag</strong><label>Reason<input required maxLength={120} value={risk.title} onChange={(event) => setRisk((state) => ({ ...state, title: event.target.value }))} /></label><label>Details<textarea required minLength={5} maxLength={500} value={risk.details} onChange={(event) => setRisk((state) => ({ ...state, details: event.target.value }))} /></label><label>Points deducted<input type="number" min={1} max={60} value={risk.deduction} onChange={(event) => setRisk((state) => ({ ...state, deduction: event.target.value }))} /></label><button className="button button-light" disabled={busy}><Plus size={12} /> Save risk flag</button></form>
      <div className="admin-member-risk-events"><strong>Risk history</strong>{events.length ? events.map((event) => <article key={event.id}><div><b>{event.title} · −{event.deduction}</b><span>{event.details}</span>{event.resolvedAt && <small>Resolved: {event.resolutionNote || "Admin reviewed"}</small>}</div>{event.resolvedAt ? <span className="age-mark green">Resolved</span> : <button type="button" className="button button-light small-action" disabled={busy} onClick={() => void resolveEvent(event.id)}>Resolve</button>}</article>) : <p>No risk events recorded for this member.</p>}</div>
      {message && <p className="auth-error" role="alert">{message}</p>}
      <div className="admin-delete-member"><span>Delete profile and associated user-owned records</span><button className="button button-danger small-action" disabled={busy} onClick={() => void deleteMember()}><Trash2 size={12} /> Delete account</button></div>
      </div></section></div>}
  </>;
}

export function AdminNameReviewPanel({ requests }: { requests: NameRequest[] }) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  async function decide(id: string, decision: "APPROVE" | "REJECT") {
    setBusy(id);
    try { await jsonResult(await fetch(`/api/admin/name-changes/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, reviewerNote: notes[id] || "" }) })); notifySuccess(`Name change request ${decision === "APPROVE" ? "approved" : "rejected"} and recorded.`); window.location.reload(); }
    catch (error) { window.alert(error instanceof Error ? error.message : "Review could not be saved."); }
    finally { setBusy(""); }
  }
  return <section className="dashboard-panel dashboard-wide-panel"><div className="dashboard-panel-heading"><div><h2>ID-backed name review</h2><p>OCR mismatches and uncertain ID scans are queued for a human decision.</p></div><ShieldCheck size={16} color="#7967dc" /></div>{requests.length ? <div className="dash-item-list">{requests.map((request) => <article className="admin-name-review-row" key={request.id}><div><strong>{request.user.name || request.user.email} · {request.currentName} → {request.proposedName}</strong><span>OCR read: {request.extractedName || "No confident text"} · {request.documentMime} · {formatISTDateTime(request.createdAt, { dateStyle: "medium", timeStyle: "short" })} IST</span><a className="map-link" href={`/api/admin/name-changes/${request.id}/document`} target="_blank" rel="noreferrer">Open private ID proof</a><input className="admin-inline-input" placeholder="Review note" value={notes[request.id] || ""} onChange={(event) => setNotes((state) => ({ ...state, [request.id]: event.target.value }))} /></div><div><button className="button button-light small-action" disabled={busy === request.id} onClick={() => void decide(request.id, "REJECT")}>Reject</button><button className="button button-primary small-action" disabled={busy === request.id} onClick={() => void decide(request.id, "APPROVE")}>Approve name</button></div></article>)}</div> : <div className="empty-state">No identity requests are waiting for review.</div>}</section>;
}

export function AdminMessageCenter({ users, onBroadcast }: { users: { id: string; name: string | null; email: string }[]; onBroadcast?: () => void }) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [userId, setUserId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [deadline, setDeadline] = useState("AUTO");
  const [defaultDeadlineDays, setDefaultDeadlineDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [message, setMessage] = useState("");
  const [closureNote, setClosureNote] = useState("");
  const [threadFilter, setThreadFilter] = useState<"ALL" | "OPEN" | "CLOSED">("ALL");
  async function refresh() { const result = await jsonResult(await fetch("/api/admin/messages", { cache: "no-store" })); setThreads(result.threads); }
  useEffect(() => {
    void refresh().catch((error) => setMessage(error instanceof Error ? error.message : "Inbox unavailable."));
    void fetch("/api/admin/reminders", { cache: "no-store" }).then(jsonResult).then((result) => setDefaultDeadlineDays(result.settings?.supportReplyDeadlineDays ?? 7)).catch(() => undefined);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh().catch(() => undefined); }, 20_000);
    return () => window.clearInterval(timer);
  }, []);
  const selected = threads.find((thread) => thread.id === selectedId);
  const filteredUsers = useMemo(() => users, [users]);
  const visibleThreads = useMemo(() => threads.filter((thread) => threadFilter === "ALL" || (threadFilter === "CLOSED" ? thread.status === "CLOSED" : thread.status !== "CLOSED")), [threads, threadFilter]);
  function startNewConversation() { setSelectedId(""); setUserId(""); setSubject(""); setBody(""); setClosureNote(""); setMessage(""); }
  async function draftWithGroq() {
    if (selected?.status === "CLOSED") return;
    setDrafting(true); setMessage("");
    const context = selected?.messages.map((item) => `${item.isAdmin ? "Admin" : "Member"}: ${item.body}`).join("\n") || body || "Write a brief acknowledgement and ask what information is needed to proceed.";
    try {
      const result = await jsonResult(await fetch("/api/admin/messages/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject: subject || selected?.subject || "Foundly support", context }) }));
      setBody(result.draft);
      setMessage("Zerg drafted the message. Review and edit it before sending.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "AI draft could not be created."); }
    finally { setDrafting(false); }
  }
  async function closeSelectedThread() {
    if (!selectedId || !selected || selected.status === "CLOSED") return;
    if (!window.confirm("Close and record this conversation? Once closed, neither the member nor an administrator can add messages to it.")) return;
    setBusy(true); setMessage("");
    try {
      await jsonResult(await fetch("/api/admin/messages", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ threadId: selectedId, action: "CLOSE", note: closureNote }) }));
      setClosureNote("");
      setBody("");
      await refresh();
      setMessage("Conversation closed and the administrator, deadline, and note were recorded in the audit log.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Conversation could not be closed."); }
    finally { setBusy(false); }
  }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected?.status === "CLOSED") { setMessage("This conversation is closed and read-only. Start a new conversation to contact this member."); return; }
    setBusy(true); setMessage("");
    try {
      const result = await jsonResult(await fetch("/api/admin/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(selectedId ? { threadId: selectedId } : { userId, subject }), body, ...(deadline !== "AUTO" ? { replyDeadlineHours: Number(deadline) } : {}) }) }));
      setMessage(result.emailSent ? "Message saved and email delivered." : "Message saved in the inbox. Email delivery is not configured or did not succeed.");
      setBody(""); setSubject(""); setSelectedId(""); await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Message could not be sent."); }
    finally { setBusy(false); }
  }
  return <section className="dashboard-panel dashboard-wide-panel admin-message-center">
    <div className="dashboard-panel-heading">
      <div><h2>Central member email &amp; inbox</h2><p>Read and reply to member conversations. Closed conversations are permanently read-only.</p></div>
      <div className="admin-tools"><button type="button" className="button button-light small-action" onClick={startNewConversation}><Plus size={13} /> New conversation</button>{onBroadcast && <button type="button" className="button button-light small-action" onClick={onBroadcast}>Bulk or individual email</button>}<Mail size={16} color="#7967dc" /></div>
    </div>
    <div className="admin-message-layout">
      <aside className="admin-thread-list-panel" aria-label="Conversation list">
        <div className="thread-list-heading"><strong>Conversations</strong><span>{threads.length} total</span></div>
        <div className="thread-filter-row" aria-label="Filter conversations">
          {(["ALL", "OPEN", "CLOSED"] as const).map((filter) => <button type="button" key={filter} className={threadFilter === filter ? "selected" : ""} aria-pressed={threadFilter === filter} onClick={() => setThreadFilter(filter)}>{filter === "ALL" ? "All" : filter === "OPEN" ? "Open" : "Closed"}</button>)}
        </div>
        <div className="admin-thread-list">{visibleThreads.map((thread) => <button type="button" key={thread.id} className={`message-thread-button ${selectedId === thread.id ? "selected" : ""} ${thread.highPriority ? "high-priority" : ""}`} onClick={() => { setSelectedId(thread.id); setUserId(thread.userId); setSubject(thread.subject); setBody(""); setClosureNote(""); }}>
          <strong>{thread.subject}</strong><span>{thread.user.name || thread.user.email}</span><small>{thread.status.replaceAll("_", " ")}{thread.replyDueAt ? ` · member due ${formatISTDateTime(thread.replyDueAt, { dateStyle: "medium", timeStyle: "short" })} IST` : ""}{thread.adminReplyDueAt ? ` · admin due ${formatISTDateTime(thread.adminReplyDueAt, { dateStyle: "medium", timeStyle: "short" })} IST` : thread.adminReplyOverdueAt ? " · admin overdue" : ""}</small>
        </button>)}{!visibleThreads.length && <p className="thread-list-empty">No {threadFilter === "ALL" ? "conversations" : `${threadFilter.toLowerCase()} conversations`} to show.</p>}</div>
      </aside>
      <div className="admin-thread-content">
        {selected ? <>
          <div className="thread-detail-heading"><div><span>Conversation</span><h3>{selected.subject}</h3><small>{selected.user.name || selected.user.email} · {selected.user.email}</small></div><span className={`thread-status-pill ${selected.status === "CLOSED" ? "is-closed" : "is-open"}`}>{selected.status.replaceAll("_", " ")}</span></div>
          <div className="message-history">{selected.messages.map((item) => <article className={`message-bubble ${item.isAdmin ? "from-admin" : "from-member"}`} key={item.id}><strong>{item.isAdmin ? "Foundly support" : item.sender.name || item.sender.email}</strong><p>{item.body}</p><small>{formatISTDateTime(item.createdAt) + " IST"}</small></article>)}{!selected.messages.length && <p className="thread-list-empty">No messages in this conversation yet.</p>}</div>
          {selected.status === "CLOSED" ? <div className="thread-closed-notice"><strong>Closed · read-only</strong><span>This conversation is permanently locked. Neither the member nor an administrator can add or change messages.</span></div> : <div className="admin-thread-close"><div><strong>Close conversation</strong><span>Closing records this thread and permanently disables replies.</span></div><label>Closure note for audit record<input maxLength={1000} value={closureNote} onChange={(event) => setClosureNote(event.target.value)} placeholder="Optional reason or resolution" /></label><button type="button" className="button button-light small-action" disabled={busy} onClick={() => void closeSelectedThread()}>Close &amp; record</button></div>}
        </> : <div className="thread-compose-heading"><span>{selectedId ? "Conversation unavailable" : "New conversation"}</span><h3>{selectedId ? "Select another conversation" : "Contact a member"}</h3><p>Choose a member and compose a message. The new conversation will be saved to the inbox.</p></div>}
        {(!selected || selected.status !== "CLOSED") && <>
          <div className="thread-reply-heading"><strong>{selected ? "Reply to conversation" : "Compose message"}</strong>{selected && <span>Replies are added to the conversation history.</span>}</div>
          <form className="admin-compose-form" onSubmit={send}>
            <div className="thread-compose-actions"><span>Message editor</span><button type="button" className="button button-light small-action" disabled={drafting || busy} onClick={() => void draftWithGroq()}>{drafting ? "Zerg is drafting…" : "Draft with Zerg"}</button></div>
            {!selected && <><label>Member<select required value={userId} onChange={(event) => setUserId(event.target.value)}><option value="">Choose a member</option>{filteredUsers.map((user) => <option key={user.id} value={user.id}>{user.name || user.email} · {user.email}</option>)}</select></label><label>Subject<input required minLength={3} maxLength={120} value={subject} onChange={(event) => setSubject(event.target.value)} /></label></>}
            <label>Message<textarea required minLength={3} maxLength={5000} value={body} onChange={(event) => setBody(event.target.value)} placeholder={selected ? "Write a reply…" : "Write your message…"} /></label>
            <label>Reply deadline<select value={deadline} onChange={(event) => setDeadline(event.target.value)}><option value="AUTO">Automation default ({defaultDeadlineDays} days)</option><option value="168">7 days · default</option><option value="24">24 hours</option><option value="48">48 hours</option><option value="72">72 hours</option><option value="0">No required reply</option></select></label>
            <button className="button button-primary" disabled={busy}><Send size={13} /> {selected ? "Send reply" : "Send email and save"}</button>
          </form>
        </>}
      </div>
    </div>
    {message && <p className="account-feedback" role="status">{message}</p>}
  </section>;
}

export function AdminAutomationPanel({ settings, lastRunAt }: { settings: { unclaimedReminderEnabled: boolean; unclaimedReminderDays: number; lastReminderRunAt: string | null; supportReplyDeadlineDays?: number; supportReminderCount?: number; newsletterEnabled?: boolean; newsletterInterval?: number; newsletterUnit?: string; newsletterNextRunAt?: string | null; lastNewsletterRunAt?: string | null }; lastRunAt: string | null }) {
  const [enabled, setEnabled] = useState(settings.unclaimedReminderEnabled);
  const [days, setDays] = useState(String(settings.unclaimedReminderDays));
  const [newsletterEnabled, setNewsletterEnabled] = useState(Boolean(settings.newsletterEnabled));
  const [newsletterInterval, setNewsletterInterval] = useState(String(settings.newsletterInterval ?? 1));
  const [newsletterUnit, setNewsletterUnit] = useState(settings.newsletterUnit ?? "MONTH");
  const [supportReplyDeadlineDays, setSupportReplyDeadlineDays] = useState(String(settings.supportReplyDeadlineDays ?? 7));
  const [supportReminderCount, setSupportReminderCount] = useState(String(settings.supportReminderCount ?? 2));
  const [newsletterNextRunAt, setNewsletterNextRunAt] = useState<string | null>(settings.newsletterNextRunAt ?? null);
  const [lastNewsletterRunAt, setLastNewsletterRunAt] = useState<string | null>(settings.lastNewsletterRunAt ?? null);
  const [busy, setBusy] = useState(false);
  const [newsletterBusy, setNewsletterBusy] = useState(false);
  const [supportBusy, setSupportBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [newsletterMessage, setNewsletterMessage] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  useEffect(() => {
    setNewsletterEnabled(Boolean(settings.newsletterEnabled));
    setNewsletterInterval(String(settings.newsletterInterval ?? 1));
    setNewsletterUnit(settings.newsletterUnit ?? "MONTH");
    setNewsletterNextRunAt(settings.newsletterNextRunAt ?? null);
    setLastNewsletterRunAt(settings.lastNewsletterRunAt ?? null);
    setSupportReplyDeadlineDays(String(settings.supportReplyDeadlineDays ?? 7));
    setSupportReminderCount(String(settings.supportReminderCount ?? 2));
  }, [settings.newsletterEnabled, settings.newsletterInterval, settings.newsletterUnit, settings.newsletterNextRunAt, settings.lastNewsletterRunAt, settings.supportReplyDeadlineDays, settings.supportReminderCount]);
  async function saveSettings() {
    setBusy(true); setMessage("");
    try { await jsonResult(await fetch("/api/admin/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "settings", enabled, intervalDays: Number(days) }) })); setMessage("Reminder schedule saved. The daily maintenance job will send eligible items on this cadence."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Settings could not be saved."); }
    finally { setBusy(false); }
  }
  async function saveSupportAutomation() {
    setSupportBusy(true); setSupportMessage("");
    try {
      const response = await jsonResult(await fetch("/api/admin/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "support-settings", replyDeadlineDays: Number(supportReplyDeadlineDays), reminderCount: Number(supportReminderCount) }) }));
      setSupportReplyDeadlineDays(String(response.settings?.supportReplyDeadlineDays ?? supportReplyDeadlineDays));
      setSupportReminderCount(String(response.settings?.supportReminderCount ?? supportReminderCount));
      setSupportMessage("Member reply deadline and reminder policy saved. New admin messages will use this policy by default.");
    } catch (error) { setSupportMessage(error instanceof Error ? error.message : "Support reply automation could not be saved."); }
    finally { setSupportBusy(false); }
  }
  async function sendNow() {
    setBusy(true); setMessage("");
    try { const result = await jsonResult(await fetch("/api/admin/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "send" }) })); setMessage(`High-priority reminder run finished: ${result.result.sent} email(s) delivered, ${result.result.failed} failed.`); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Reminder run failed."); }
    finally { setBusy(false); }
  }
  async function saveNewsletterSchedule() {
    setNewsletterBusy(true); setNewsletterMessage("");
    try {
      const response = await jsonResult(await fetch("/api/admin/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "newsletter-settings", enabled: newsletterEnabled, interval: Number(newsletterInterval), unit: newsletterUnit }) }));
      const next = response.settings?.newsletterNextRunAt;
      setNewsletterNextRunAt(next ?? null);
      setNewsletterMessage(newsletterEnabled ? `Saved. The next newsletter is scheduled for ${next ? formatISTDateTime(next) + " IST" : "the next scheduler run"}.` : "Newsletter automation is off. No scheduled newsletter will be sent.");
    } catch (error) { setNewsletterMessage(error instanceof Error ? error.message : "Newsletter schedule could not be saved."); }
    finally { setNewsletterBusy(false); }
  }
  async function toggleNewsletter(enabled: boolean) {
    const previous = newsletterEnabled;
    setNewsletterEnabled(enabled); setNewsletterBusy(true); setNewsletterMessage("");
    try {
      const response = await jsonResult(await fetch("/api/admin/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "newsletter-settings", enabled, interval: Number(newsletterInterval), unit: newsletterUnit }) }));
      setNewsletterNextRunAt(response.settings?.newsletterNextRunAt ?? null);
      setNewsletterMessage(enabled ? "Newsletter automation is on. The first issue is scheduled using the current cadence." : "Newsletter automation is off. No further scheduled email will be sent.");
    } catch (error) { setNewsletterEnabled(previous); setNewsletterMessage(error instanceof Error ? error.message : "Newsletter switch could not be saved."); }
    finally { setNewsletterBusy(false); }
  }
  async function sendNewsletterNow() {
    setNewsletterBusy(true); setNewsletterMessage("");
    try {
      const result = await jsonResult(await fetch("/api/admin/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ audience: "USERS" }) }));
      setLastNewsletterRunAt(new Date().toISOString());
      setNewsletterMessage(`Newsletter sent to ${result.sent ?? 0} member(s); ${result.failed ?? 0} failed${result.queued ? `; ${result.queued} queued` : ""}.`);
    } catch (error) { setNewsletterMessage(error instanceof Error ? error.message : "Newsletter could not be sent."); }
    finally { setNewsletterBusy(false); }
  }
  return <section className="dashboard-panel dashboard-wide-panel admin-automation"><div className="dashboard-panel-heading"><div><h2>Automation and audit exports</h2><p>Schedule community newsletters and automate member reminders.</p></div><Clock3 size={16} color="#7967dc" /></div><section className="automation-support-settings"><div className="automation-newsletter-heading"><div><strong>Support reply follow-up</strong><small>Member replies are reminded by email and closed automatically when the response window expires.</small></div><span className="automation-state-pill is-on">ACTIVE</span></div><div className="automation-newsletter-controls"><label className="automation-unit-field">Close unanswered after<select value={supportReplyDeadlineDays} onChange={(event) => setSupportReplyDeadlineDays(event.target.value)}><option value="1">1 day</option><option value="2">2 days</option><option value="3">3 days</option><option value="5">5 days</option><option value="7">7 days</option><option value="10">10 days</option><option value="14">14 days</option><option value="30">30 days</option></select></label><label className="automation-unit-field">Send reminders<select value={supportReminderCount} onChange={(event) => setSupportReminderCount(event.target.value)}><option value="1">1 reminder</option><option value="2">2 reminders</option></select></label><button type="button" className="button button-primary" disabled={supportBusy} onClick={() => void saveSupportAutomation()}><Check size={13} /> {supportBusy ? "Saving…" : "Save reply policy"}</button></div><p className="automation-scheduler-note">Missed deadlines are closed and marked high priority for administrator review. New admin messages use this policy unless an individual deadline is selected.</p>{supportMessage && <p className="account-feedback" role="status">{supportMessage}</p>}</section><div className="automation-newsletter"><div className="automation-newsletter-heading"><div><strong>Community newsletter schedule</strong><small>Emails the latest 24-page community report and PDF to every registered member.</small></div><span className={`automation-state-pill ${newsletterEnabled ? "is-on" : ""}`}>{newsletterEnabled ? "ACTIVE" : "OFF"}</span></div><div className="automation-newsletter-controls"><label className="newsletter-schedule-toggle"><input type="checkbox" role="switch" checked={newsletterEnabled} onChange={(event) => void toggleNewsletter(event.target.checked)} /><span className="newsletter-switch-track" aria-hidden="true"><i /></span><span>Automatic newsletter delivery</span></label><label className="automation-interval-field">Send every<input type="number" min={1} max={999} value={newsletterInterval} onChange={(event) => setNewsletterInterval(event.target.value)} /></label><label className="automation-unit-field">Frequency<select value={newsletterUnit} onChange={(event) => setNewsletterUnit(event.target.value)}><option value="SECOND">Seconds</option><option value="MINUTE">Minutes</option><option value="HOUR">Hours</option><option value="MONTH">Months</option></select></label><button type="button" className="button button-primary" disabled={newsletterBusy} onClick={() => void saveNewsletterSchedule()}><Check size={13} /> {newsletterBusy ? "Saving…" : "Save newsletter schedule"}</button><button type="button" className="button button-light" disabled={newsletterBusy} onClick={() => void sendNewsletterNow()}><Send size={13} /> Send now</button></div><div className="automation-newsletter-meta"><span>Next send: {newsletterEnabled && newsletterNextRunAt ? formatISTDateTime(newsletterNextRunAt) + " IST" : "Not scheduled"}</span><span>Last run: {lastNewsletterRunAt ? formatISTDateTime(lastNewsletterRunAt) + " IST" : "No newsletters sent yet"}</span></div><p className="automation-scheduler-note">The server scheduler checks this cadence when its protected cron endpoint runs. Local preview checks while the admin dashboard is open.</p>{newsletterMessage && <p className="account-feedback" role="status">{newsletterMessage}</p>}</div><div className="automation-settings"><label className="consent-row"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /><span>Automatically email item owners after reports are more than 30 days old</span></label><label>Repeat every<select value={days} onChange={(event) => setDays(event.target.value)}><option value="7">7 days</option><option value="30">30 days</option></select></label><button className="button button-primary" onClick={() => void saveSettings()} disabled={busy}><Check size={13} /> Save reminder schedule</button><button className="button button-light" onClick={() => void sendNow()} disabled={busy}><Send size={13} /> Send high-priority emails now</button></div><div className="automation-meta"><span>Last reminder run: {settings.lastReminderRunAt ? formatISTDateTime(settings.lastReminderRunAt) + " IST" : "Not run yet"}</span><span>Daily maintenance status: {lastRunAt ? formatISTDateTime(lastRunAt) + " IST" : "Waiting for cron setup"}</span></div><div className="audit-downloads"><a className="button button-light" href="/api/admin/audit-report"><ArrowDownToLine size={13} /> Download 100-page live audit PDF</a><a className="button button-light" href="/api/admin/audit.csv"><ArrowDownToLine size={13} /> Download audit CSV</a></div>{message && <p className="account-feedback" role="status">{message}</p>}</section>;
}

export function AdminReportReminderButton({ itemId }: { itemId: string }) {
  const [busy, setBusy] = useState(false);
  return <button type="button" className="button button-light small-action" disabled={busy} onClick={async () => { setBusy(true); try { const result = await jsonResult(await fetch("/api/admin/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "send", itemId }) })); notifySuccess(`Reminder email run completed: ${result.result.sent} sent, ${result.result.failed} failed.`); } catch (error) { window.alert(error instanceof Error ? error.message : "Email could not be sent."); } finally { setBusy(false); } }}><Mail size={11} /> Email owner</button>;
}

export function AdminWorkAlerts({ waitingReplies, pendingComplaints, pendingNameReviews, urgentComplaints, overdueAdminReplies, onReview }: { waitingReplies: number; pendingComplaints: number; pendingNameReviews: number; urgentComplaints: number; overdueAdminReplies: number; onReview: () => void }) {
  const [open, setOpen] = useState(false);
  // Only include work that needs an administrator response. Overdue member
  // replies are not admin tasks, and overdue admin replies are already part of
  // the waiting support thread count.
  const total = Math.max(0, waitingReplies) + Math.max(0, pendingComplaints) + Math.max(0, pendingNameReviews);
  useEffect(() => {
    if (!total) { setOpen(false); return; }
    const key = `foundly-admin-work-alert-${new Date().toISOString().slice(0, 10)}`;
    if (!sessionStorage.getItem(key)) setOpen(true);
  }, [total]);
  if (!open || !total) return null;
  const dismiss = () => { sessionStorage.setItem(`foundly-admin-work-alert-${new Date().toISOString().slice(0, 10)}`, "dismissed"); setOpen(false); };
  return <div className="dialog-backdrop admin-alert-backdrop"><section className="upload-dialog admin-work-alert" role="alertdialog" aria-modal="true" aria-labelledby="admin-work-alert-title"><div className="dialog-head"><div className="admin-alert-title"><span><AlertTriangle size={17} /></span><div><h2 id="admin-work-alert-title">Administrator work needs review <b className="admin-review-count">{total} pending</b></h2><p>Dismissal does not complete or reset any pending work.</p></div></div><button className="icon-button" onClick={dismiss} aria-label="Dismiss reminder"><X size={15} /></button></div><div className="dialog-content"><ul>{waitingReplies > 0 && <li><b>{waitingReplies}</b> support thread(s) are waiting for an admin reply. Unspecified response deadlines default to seven days.</li>}{pendingComplaints > 0 && <li><b>{pendingComplaints}</b> complaint(s) remain open or in review.</li>}{pendingNameReviews > 0 && <li><b>{pendingNameReviews}</b> identity/name-change request(s) need verification.</li>}{urgentComplaints > 0 && <li><b>{urgentComplaints}</b> open complaint(s) are marked high priority.</li>}{overdueAdminReplies > 0 && <li><b>{overdueAdminReplies}</b> admin response(s) passed the seven-day target and two-day grace.</li>}</ul><div className="admin-alert-actions"><button className="button button-light" onClick={dismiss}>Dismiss reminder</button><button className="button button-primary" onClick={() => { dismiss(); onReview(); }}>Review admin work</button></div></div></section></div>;
}

export function AdminDataControls() {
  const [open, setOpen] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function deleteAll() {
    setBusy(true); setMessage("");
    try {
      const result = await jsonResult(await fetch("/api/admin/data", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation: phrase }) }));
      setMessage("Community records were deleted. Your active administrator account was retained.");
      notifySuccess("Community records deleted. Your administrator account was retained.");
      setOpen(false); setPhrase("");
      window.location.reload();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Records could not be deleted."); }
    finally { setBusy(false); }
  }
  return <section className="dashboard-panel dashboard-wide-panel admin-data-delete-panel"><div className="dashboard-panel-heading"><div><h2>Bulk community data removal</h2><p>Delete all members, reports, claims, courier records, messages, notifications, and audit history. Your current administrator login is retained.</p></div><Trash2 size={16} color="#cf4d59" /></div><button className="button button-danger" onClick={() => setOpen(true)}><Trash2 size={13} /> Delete all community data</button>{message && <p className="account-feedback" role="status">{message}</p>}{open && <div className="dialog-backdrop" role="presentation"><section className="upload-dialog admin-delete-all-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-all-title"><div className="dialog-head"><div><h2 id="delete-all-title">Permanently delete community data?</h2><p>This cannot be undone. Your current admin account and login remain.</p></div><button className="icon-button" disabled={busy} onClick={() => setOpen(false)} aria-label="Close deletion dialog"><X size={15} /></button></div><div className="dialog-content"><label>Type <b>DELETE ALL COMMUNITY DATA</b> to continue<input autoComplete="off" value={phrase} onChange={(event) => setPhrase(event.target.value)} /></label><div className="admin-alert-actions"><button className="button button-light" disabled={busy} onClick={() => setOpen(false)}>Cancel</button><button className="button button-danger" disabled={busy || phrase !== "DELETE ALL COMMUNITY DATA"} onClick={() => void deleteAll()}>{busy ? "Deleting records…" : "Delete all community data"}</button></div></div></section></div>}</section>;
}
