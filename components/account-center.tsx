"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Check, Clock3, Mail, MapPin, MessageCircle, Plus, ShieldCheck, Trash2, UserRound, X } from "lucide-react";
import { ProfilePhotoPanel } from "@/components/profile-photo-panel";
import { ProfileSignaturePanel } from "@/components/profile-signature-panel";
import { LocationMapPicker } from "@/components/location-map-picker";
import { postalLookupMessage, usePostalCodeLookup } from "@/components/use-postal-code-lookup";
import { notifySuccess } from "@/lib/client-feedback";
import { getBestDeviceLocation } from "@/lib/device-location";
import { formatISTDateTime, formatISTTime } from "@/lib/time-format";

type RiskEvent = { id: string; title: string; details: string; deduction: number; createdAt: string };
type AccountProfile = { id: string; name: string | null; email: string; phone: string | null; addressLine1: string | null; addressLine2: string | null; city: string | null; region: string | null; postalCode: string | null; country: string | null; latitude: number | null; longitude: number | null; accountStatus: string; passwordChangedAt: string; lastLoginAt: string };
type Thread = { id: string; subject: string; status: string; requireReply: boolean; replyDueAt: string | null; replyRemindersSent: number; highPriority: boolean; adminReplyDueAt: string | null; adminReplyOverdueAt: string | null; lastMessageAt: string; messages: { id: string; isAdmin: boolean; body: string; createdAt: string }[] };
type Props = { profile: AccountProfile; risk: { score: number; band: "red" | "yellow" | "green"; passwordAgeDays: number; passwordExpired: boolean; overdueReplies: number; accountStatus: string; events: RiskEvent[] }; view?: "profile" | "messages"; signatureUrl?: string | null; avatarUrl?: string | null };

async function resultOf(response: Response) {
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "This action could not be completed.");
  return result;
}

function emailDeliveryNote(value: unknown) {
  const email = value && typeof value === "object" ? value as { sent?: number; failed?: number; queued?: number } : {};
  return `Email alert: ${email.sent ?? 0} sent, ${email.failed ?? 0} failed, ${email.queued ?? 0} queued.`;
}

function HealthMeter({ score, band }: { score: number; band: string }) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const color = band === "red" ? "#e44f5a" : band === "yellow" ? "#e3aa38" : "#79b878";
  return <div className={`health-meter ${band}`} role="img" aria-label={`Account health ${score} percent`}>
    <svg viewBox="0 0 140 140" aria-hidden="true">
      <circle className="health-meter-track" cx="70" cy="70" r={radius} />
      <motion.circle className="health-meter-value" cx="70" cy="70" r={radius} stroke={color} strokeDasharray={circumference} initial={{ strokeDashoffset: circumference }} animate={{ strokeDashoffset: circumference * (1 - Math.max(0, Math.min(100, score)) / 100) }} transition={{ duration: 1.1, ease: "easeOut" }} />
    </svg>
    <div className="health-meter-copy"><strong>{score}<small>%</small></strong><span>account health</span></div>
  </div>;
}

function SupportInbox({ userId }: { userId: string }) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [closureNote, setClosureNote] = useState("");
  async function refresh() { const data = await resultOf(await fetch("/api/messages", { cache: "no-store" })); setThreads(data.threads); }
  useEffect(() => {
    void refresh().catch((error) => setMessage(error instanceof Error ? error.message : "Inbox unavailable."));
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh().catch(() => undefined); }, 20_000);
    return () => window.clearInterval(timer);
  }, [userId]);
  const selected = useMemo(() => threads.find((thread) => thread.id === selectedId), [threads, selectedId]);
  function startNewConversation() { setSelectedId(""); setSubject(""); setBody(""); setClosureNote(""); setMessage(""); }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected?.status === "CLOSED") { setMessage("This conversation is closed and read-only. Start a new conversation to contact support."); return; }
    setBusy(true); setMessage("");
    try {
      const data = await resultOf(await fetch("/api/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(selectedId ? { threadId: selectedId } : { subject }), body }) }));
      setSelectedId(data.threadId); setSubject(""); setBody("");
      setMessage(data.emailSent ? "Your message was saved and email alerts were sent." : "Your message is saved in the admin inbox.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Message could not be sent."); }
    finally { setBusy(false); }
  }
  async function closeSelected() {
    if (!selectedId || !selected || selected.status === "CLOSED") return;
    if (!window.confirm("Close and record this conversation? Once closed, neither you nor support can add messages to it.")) return;
    setBusy(true); setMessage("");
    try {
      await resultOf(await fetch("/api/messages", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ threadId: selectedId, action: "CLOSE", note: closureNote }) }));
      setClosureNote(""); await refresh();
      setMessage("Conversation closed and recorded. It is now read-only. Start a new conversation if you need more help.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Conversation could not be closed."); }
    finally { setBusy(false); }
  }
  return <section className="dashboard-panel dashboard-wide-panel" id="my-messages">
    <div className="dashboard-panel-heading"><div><h2>Messages with Foundly support</h2><p>Replies and administrator deadlines are recorded here.</p></div><div className="admin-tools"><button type="button" className="button button-light small-action" onClick={startNewConversation}><Plus size={13} /> New conversation</button><MessageCircle size={16} color="#7967dc" /></div></div>
    <div className="account-inbox-layout"><div className="account-thread-list"><div className="thread-list-heading"><strong>Your conversations</strong><span>{threads.length} total</span></div>{threads.map((thread) => <button type="button" key={thread.id} className={`message-thread-button ${selectedId === thread.id ? "selected" : ""} ${thread.highPriority ? "high-priority" : ""}`} onClick={() => { setSelectedId(thread.id); setSubject(thread.subject); setBody(""); setClosureNote(""); }}><strong>{thread.subject}</strong><small>{thread.status.replaceAll("_", " ")}{thread.replyDueAt ? ` · reply due ${formatISTDateTime(thread.replyDueAt) + " IST"}` : ""}{thread.adminReplyDueAt ? ` - admin reply due ${formatISTDateTime(thread.adminReplyDueAt) + " IST"}` : thread.adminReplyOverdueAt ? " - admin response overdue" : ""}</small></button>)}{!threads.length && <span className="empty-state">No messages yet. Send a note to the admin team.</span>}</div>
      <div className="admin-thread-content">{selected ? <div className="thread-detail-heading"><div><span>Conversation</span><h3>{selected.subject}</h3><small>Foundly support</small></div><span className={`thread-status-pill ${selected.status === "CLOSED" ? "is-closed" : "is-open"}`}>{selected.status.replaceAll("_", " ")}</span></div> : <div className="thread-compose-heading"><span>New conversation</span><h3>Contact Foundly support</h3><p>Start a new conversation if you need help with a different matter.</p></div>}<div className="message-history">{selected?.messages.map((item) => <article key={item.id} className={`message-bubble ${item.isAdmin ? "from-admin" : "from-member"}`}><strong>{item.isAdmin ? "Foundly support" : "You"}</strong><p>{item.body}</p><small>{formatISTDateTime(item.createdAt) + " IST"}</small></article>)}</div>
        {selected && selected.status === "CLOSED" && <div className="thread-closed-notice"><strong>Closed · read-only</strong><span>This conversation is permanently locked. Messages can no longer be added or changed.</span></div>}
        {selected && selected.status !== "CLOSED" && <div className="admin-thread-close"><div><strong>Close conversation</strong><span>Closing records this thread and permanently disables replies.</span></div><label>Closure note for the record<input maxLength={1000} value={closureNote} onChange={(event) => setClosureNote(event.target.value)} placeholder="Optional reason or resolution" /></label><button type="button" className="button button-light small-action" disabled={busy} onClick={() => void closeSelected()}>Close &amp; record</button></div>}
        {(!selected || selected.status !== "CLOSED") && <form className="admin-compose-form" onSubmit={send}>{!selectedId && <label>Subject<input required minLength={3} maxLength={120} value={subject} onChange={(event) => setSubject(event.target.value)} /></label>}<label>{selectedId ? "Reply" : "Message"}<textarea required minLength={3} maxLength={5000} value={body} onChange={(event) => setBody(event.target.value)} placeholder="How can the Foundly team help?" /></label><button className="button button-primary" disabled={busy}><Mail size={13} /> {busy ? "Sending…" : selectedId ? "Send reply" : "Email admin"}</button></form>}
      </div></div>{message && <p className="account-feedback" role="status">{message}</p>}
  </section>;
}

export function UserAccountCenter({ profile, risk, view = "profile", signatureUrl, avatarUrl }: Props) {
  const [fields, setFields] = useState({ phone: profile.phone || "", addressLine1: profile.addressLine1 || "", addressLine2: profile.addressLine2 || "", city: profile.city || "", region: profile.region || "", postalCode: profile.postalCode || "", country: profile.country || "", latitude: profile.latitude?.toString() || "", longitude: profile.longitude?.toString() || "" });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [proposedName, setProposedName] = useState("");
  const [manualNameEdit, setManualNameEdit] = useState(false);
  const [identityDocument, setIdentityDocument] = useState<File | null>(null);
  const [pdfPassword, setPdfPassword] = useState("");
  const [nameScan, setNameScan] = useState<{ status: "READ" | "NEEDS_REVIEW"; recognizedName: string | null; message: string } | null>(null);
  const [scanningName, setScanningName] = useState(false);
  const nameScanSequence = useRef(0);
  const [password, setPassword] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [locationHistoryEnabled, setLocationHistoryEnabled] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState("Current device");
  const [locationHistoryMessage, setLocationHistoryMessage] = useState("");
  const [lastLocationTime, setLastLocationTime] = useState("");
  const [locationMessage, setLocationMessage] = useState("");
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const gpsPostalCode = useRef("");
  const postalCodeForLookup = gpsPostalCode.current === fields.postalCode ? "" : fields.postalCode;
  const postalLookupState = usePostalCodeLookup(postalCodeForLookup, fields.country, (address) => setFields((current) => {
    if (gpsPostalCode.current && gpsPostalCode.current === current.postalCode) return current;
    return { ...current, city: address.city, region: address.region, country: address.country };
  }));

  async function recordConsentedLocation() {
    if (!navigator.geolocation) { setLocationHistoryMessage("This browser does not provide location access."); return; }
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        const response = await fetch("/api/session/telemetry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true, latitude: coords.latitude, longitude: coords.longitude }) });
        const data = await response.json(); if (!response.ok) throw new Error(data.error || "Location sample was not saved.");
        setLastLocationTime(formatISTTime(new Date(), { hour: "2-digit", minute: "2-digit", second: "2-digit" })); setLocationHistoryMessage("Private location sample saved for this signed-in session.");
      } catch (error) { setLocationHistoryMessage(error instanceof Error ? error.message : "Location sample was not saved."); }
    }, () => setLocationHistoryMessage("Location permission is off. Allow it in the browser to continue sharing samples."), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }
  useEffect(() => {
    void fetch("/api/session/telemetry", { cache: "no-store" }).then((response) => response.json()).then((data) => { setLocationHistoryEnabled(Boolean(data.enabled)); setDeviceLabel(data.deviceLabel || "Current device"); if (data.recent?.[0]?.recordedAt) setLastLocationTime(formatISTTime(data.recent[0].recordedAt, { hour: "2-digit", minute: "2-digit", second: "2-digit" })); }).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!locationHistoryEnabled) return;
    void recordConsentedLocation();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void recordConsentedLocation(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [locationHistoryEnabled]);
  async function setLocationConsent(enabled: boolean) {
    setLocationHistoryMessage("");
    if (enabled) { setLocationHistoryEnabled(true); return; }
    try {
      const response = await fetch("/api/session/telemetry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) });
      if (!response.ok) throw new Error("Location tracking preference could not be saved.");
      setLocationHistoryEnabled(false); setLocationHistoryMessage("Location history is now paused.");
    } catch (error) { setLocationHistoryMessage(error instanceof Error ? error.message : "Preference could not be saved."); }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const numberOrNull = (value: string) => value.trim() ? Number(value) : null;
      const result = await resultOf(await fetch("/api/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: fields.phone || null, addressLine1: fields.addressLine1 || null, addressLine2: fields.addressLine2 || null, city: fields.city || null, region: fields.region || null, postalCode: fields.postalCode || null, country: fields.country || null, latitude: numberOrNull(fields.latitude), longitude: numberOrNull(fields.longitude) }) }));
      const email = result.email as { sent?: number; failed?: number; queued?: number } | undefined;
      setMessage(`Profile details saved. Email: ${email?.sent ?? 0} sent, ${email?.failed ?? 0} failed, ${email?.queued ?? 0} queued.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Profile could not be saved."); }
    finally { setBusy(false); }
  }
  async function saveSignature(signature: Blob) {
    const form = new FormData();
    form.set("signature", signature, "profile-signature.png");
    const result = await resultOf(await fetch("/api/profile/signature", { method: "POST", body: form }));
    window.dispatchEvent(new Event("foundly:local-profile-updated"));
    try {
      const channel = new BroadcastChannel("foundly-profile-sync");
      channel.postMessage({ type: "profile-updated", userId: profile.id });
      channel.close();
    } catch { /* Same-tab dashboard refresh and periodic admin refresh remain available. */ }
    setMessage(`Your extracted signature was saved securely to your profile. ${emailDeliveryNote(result.email)}`);
    return `/api/profile/media/signature?updated=${Date.now()}`;
  }
  async function saveAvatar(avatar: File) {
    const form = new FormData();
    form.set("avatar", avatar, avatar.name || "profile-photo");
    const result = await resultOf(await fetch("/api/profile/avatar", { method: "POST", body: form }));
    window.dispatchEvent(new Event("foundly:local-profile-updated"));
    try {
      const channel = new BroadcastChannel("foundly-profile-sync");
      channel.postMessage({ type: "profile-updated", userId: profile.id });
      channel.close();
    } catch { /* The dashboard image is refreshed after the save. */ }
    setMessage(`Your profile photo was saved securely to your account. ${emailDeliveryNote(result.email)}`);
    return `/api/profile/media/avatar?updated=${Date.now()}`;
  }
  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!identityDocument) { setMessage("Choose an identity document to verify the name change."); return; }
    if (scanningName) { setMessage("Wait for the identity document scan to finish, then submit again."); return; }
    const submissionName = manualNameEdit ? proposedName.trim() : nameScan?.recognizedName?.trim() || "";
    if (submissionName.length < 2) { setMessage("Scan the ID to read its name, or choose Edit name to request administrator review."); return; }
    setBusy(true); setMessage(""); const form = new FormData(); form.set("proposedName", submissionName); form.set("manualReviewRequested", String(manualNameEdit)); if (!manualNameEdit && nameScan?.recognizedName) form.set("confirmedOcrName", nameScan.recognizedName); form.set("identityDocument", identityDocument); if (identityDocument.type === "application/pdf" && pdfPassword) form.set("documentPassword", pdfPassword);
    try { const data = await resultOf(await fetch("/api/profile/name-change", { method: "POST", body: form })); const success = `${data.autoVerified ? `ID name read as ${data.request?.proposedName || submissionName}; profile updated.` : manualNameEdit ? "Edited name sent for administrator review." : "The OCR name needs administrator review."} ${emailDeliveryNote(data.email)}`; setMessage(success); notifySuccess(success); window.location.reload(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Name update could not be submitted."); }
    finally { setBusy(false); }
  }
  async function scanNameDocument(file: File | null, password = "") {
    const sequence = ++nameScanSequence.current;
    setIdentityDocument(file);
    setNameScan(null);
    setProposedName("");
    setManualNameEdit(false);
    if (!file) { setScanningName(false); return; }
    setScanningName(true);
    const form = new FormData();
    form.set("identityDocument", file);
    if (file.type === "application/pdf" && password) form.set("documentPassword", password);
    try {
      const result = await resultOf(await fetch("/api/profile/name-change/scan", { method: "POST", body: form }));
      if (sequence !== nameScanSequence.current) return;
      const scan = { status: result.status === "READ" ? "READ" as const : "NEEDS_REVIEW" as const, recognizedName: typeof result.recognizedName === "string" ? result.recognizedName : null, message: String(result.message || "Document scan finished.") };
      setNameScan(scan);
      if (scan.recognizedName) setProposedName(scan.recognizedName);
    } catch (error) {
      if (sequence !== nameScanSequence.current) return;
      setNameScan({ status: "NEEDS_REVIEW", recognizedName: null, message: error instanceof Error ? `${error.message} The document can still be submitted for administrator review.` : "OCR is unavailable. The document can still be submitted for administrator review." });
    } finally {
      if (sequence === nameScanSequence.current) setScanningName(false);
    }
  }
  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (password.newPassword !== password.confirm) { setMessage("New password and confirmation do not match."); return; }
    setBusy(true); setMessage("");
    try { const result = await resultOf(await fetch("/api/profile/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: password.currentPassword, newPassword: password.newPassword }) })); const success = `Password updated. Your account health has been restored. ${result.emailSent ? "A confirmation email was sent to your registered address." : "The email alert could not be delivered."}`; setMessage(success); notifySuccess(success); window.location.reload(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Password could not be updated."); }
    finally { setBusy(false); }
  }
  async function resolveRisk(id: string) {
    const resolutionNote = window.prompt("Describe what you did to resolve this alert:"); if (!resolutionNote?.trim()) return;
    try { await resultOf(await fetch(`/api/profile/risk-events/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resolutionNote }) })); notifySuccess("Risk alert resolution recorded."); window.location.reload(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Risk alert could not be resolved."); }
  }
  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!deleteConfirm) return;
    setBusy(true); setMessage("");
    try { await resultOf(await fetch("/api/profile/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: deletePassword, confirmation: deleteConfirm }) })); notifySuccess("Your account and its records were deleted."); window.location.assign("/"); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Account could not be deleted."); setBusy(false); }
  }
  function currentLocation() {
    if (!navigator.geolocation) { setLocationMessage("Location is unavailable in this browser."); return; }
    setLocationBusy(true);
    setLocationMessage("Finding your best available GPS fix...");
    const onPosition = ({ coords }: GeolocationPosition) => {
      const accuracyMeters = coords.accuracy;
      const latitude = String(coords.latitude);
      const longitude = String(coords.longitude);
      setLocationAccuracy(coords.accuracy);
      setFields((state) => ({ ...state, latitude, longitude }));
      setLocationMessage("Location captured. Looking up the private address…");
      void (async () => {
        try {
          const url = `/api/geocode/reverse?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}&accuracy=${encodeURIComponent(String(accuracyMeters))}`;
          let response = await fetch(url, { cache: "no-store" });
          if (response.status === 429) { await new Promise((resolve) => window.setTimeout(resolve, 1100)); response = await fetch(url, { cache: "no-store" }); }
          const address = await response.json() as { addressLine1?: string; city?: string; placeName?: string; region?: string; postalCode?: string; postalCodeVerified?: boolean; country?: string; displayName?: string; error?: string };
          if (!response.ok) throw new Error(address.error || "Address lookup is unavailable.");
          if (accuracyMeters > 50) {
            setLocationMessage(`The device fix is ±${Math.round(accuracyMeters)} m, so its PIN may be from a nearby area. Your saved address and PIN were left unchanged. Enable precise device location, or search your exact address/PIN and select it on the map.`);
            return;
          }
          const found = { addressLine1: address.addressLine1 || "", city: address.city || address.placeName || "", region: address.region || "", postalCode: address.postalCode || "", country: address.country || "" };
          const filled = Object.values(found).filter(Boolean).length;
          const previousPin = fields.postalCode.replace(/\s/g, "");
          const pinMismatch = Boolean(found.postalCode && previousPin && found.postalCode !== previousPin);
          gpsPostalCode.current = found.postalCode;
          setFields((state) => ({ ...state, addressLine1: found.addressLine1, addressLine2: pinMismatch || !found.addressLine1 ? "" : state.addressLine2, city: found.city || state.city, region: found.region || state.region, postalCode: found.postalCode || (pinMismatch ? "" : state.postalCode), country: found.country || state.country }));
          const accuracyNote = accuracyMeters && accuracyMeters > 50 ? ` GPS accuracy is about ±${Math.round(accuracyMeters)} m, so the street point is approximate. Enable system Location Services on this computer or Precise Location for the browser on a phone to improve the fix.` : "";
          setLocationMessage(filled ? `Address fields and any verified PIN were auto-filled from device coordinates${address.displayName ? ` near ${address.displayName}` : ""}.${accuracyNote} ${address.country?.toLowerCase() === "india" && !address.postalCodeVerified ? "The postal directory could not confirm a PIN; enter it manually." : found.addressLine1 ? "Review the address and save it." : "The map returned no street or house number; enter those details manually."}` : "Coordinates were captured, but no street address was returned. You can enter it manually.");
        } catch (error) {
          setLocationMessage(`Coordinates saved; address lookup failed: ${error instanceof Error ? error.message : "enter the address manually."}`);
        } finally {
          setLocationBusy(false);
        }
      })();
    };
    const onImprovedFix = ({ coords }: GeolocationPosition) => {
      setFields((state) => ({ ...state, latitude: String(coords.latitude), longitude: String(coords.longitude) }));
      setLocationAccuracy(coords.accuracy);
      setLocationMessage(`Improving device GPS fix... current accuracy ±${Math.round(coords.accuracy)} m.`);
    };
    void getBestDeviceLocation(35_000, 20, onImprovedFix).then(onPosition).catch((error: unknown) => {
      const code = error && typeof error === "object" && "code" in error ? Number((error as { code?: unknown }).code) : 0;
      setLocationBusy(false);
      setLocationMessage(code === 1 ? "Location permission was denied. Allow it for this site in your browser settings, then try again." : error instanceof Error ? error.message : "Device location is unavailable. Check browser location services or enter the address manually.");
    });
  }
  async function refreshAddressFromPin(latitudeValue?: number, longitudeValue?: number) {
    const latitude = latitudeValue ?? Number(fields.latitude);
    const longitude = longitudeValue ?? Number(fields.longitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      setLocationMessage("Enter valid latitude and longitude coordinates before updating the address.");
      return;
    }
    setLocationBusy(true);
    setLocationMessage("Resolving the address for the selected map point…");
    try {
      const response = await fetch(`/api/geocode/reverse?lat=${encodeURIComponent(String(latitude))}&lon=${encodeURIComponent(String(longitude))}`, { cache: "no-store" });
      const address = await response.json() as { addressLine1?: string; city?: string; placeName?: string; region?: string; postalCode?: string; postalCodeVerified?: boolean; country?: string; displayName?: string; error?: string };
      if (!response.ok) throw new Error(address.error || "Address lookup is unavailable.");
      const city = address.city || address.placeName || "";
      gpsPostalCode.current = address.postalCode || "";
      setFields((state) => ({ ...state, addressLine1: address.addressLine1 || "", city, region: address.region || "", postalCode: address.postalCode || "", country: address.country || state.country }));
      setLocationMessage(`Address refreshed for the selected map point${address.displayName ? ` near ${address.displayName}` : ""}. ${address.country?.toLowerCase() === "india" && !address.postalCodeVerified ? "The postal directory could not confirm a PIN; enter it manually." : "Review the PIN and save it."}`);
    } catch (error) { setLocationMessage(error instanceof Error ? error.message : "Address lookup is unavailable."); }
    finally { setLocationBusy(false); }
  }

  return <div className="account-center" id="my-profile" data-view={view}>
    {view === "profile" && <section className="profile-page-hero"><div className="profile-page-avatar">{avatarUrl ? <img src={avatarUrl} alt={`${profile.name || "Member"} profile`} /> : <UserRound size={29} />}</div><div className="profile-page-identity"><span className="profile-page-kicker">MEMBER PROFILE</span><h1>{profile.name || "Foundly Member"}</h1><p><Mail size={13} /> {profile.email}</p><small>Manage your account details, address, identity documents, and security.</small></div><div className="profile-page-status"><span className={`status-badge ${profile.accountStatus.toLowerCase()}`}>ACCOUNT {profile.accountStatus.replaceAll("_", " ")}</span><span className={`profile-health-pill ${risk.band}`}><ShieldCheck size={13} /> {risk.score}% account health</span></div></section>}
    <section className="dashboard-panel dashboard-wide-panel account-health-panel">
      <div className="dashboard-panel-heading"><div><h2>Account health & safety</h2><p>Resolve security alerts and keep your account in good standing.</p></div><ShieldCheck size={16} color="#7967dc" /></div>
      <div className="health-overview"><HealthMeter score={risk.score} band={risk.band} /><div className="health-summary"><span className={`status-badge ${profile.accountStatus.toLowerCase()}`}>ACCOUNT {profile.accountStatus.replaceAll("_", " ")}</span><h3>{risk.score < 5 ? "Account blocked" : risk.band === "red" ? "Immediate attention needed" : risk.band === "yellow" ? "A few items need attention" : "Your account is in good standing"}</h3><p>Scores below 25% are red, 25“45% are yellow, and above 45% are green. Scores below 5% automatically block sign-in. An administrator can review or restore a restricted account.</p><div className="health-signals"><span><Clock3 size={13} /> Password age: {risk.passwordAgeDays} days {risk.passwordExpired ? "· overdue" : ""}</span><span><MessageCircle size={13} /> Unanswered deadlines: {risk.overdueReplies}</span></div></div></div>
      {(risk.events.length > 0 || risk.passwordExpired) && <div className="risk-events-list">{risk.passwordExpired && <article className="risk-event-row"><AlertTriangle size={15} /><div><strong>Password refresh overdue</strong><span>Change your password every 90 days to restore account health.</span></div><a href="#security-password" className="button button-light small-action">Change password</a></article>}{risk.events.map((event) => <article className="risk-event-row" key={event.id}><AlertTriangle size={15} /><div><strong>{event.title} <small>−{event.deduction} points</small></strong><span>{event.details}</span></div><button className="button button-light small-action" onClick={() => void resolveRisk(event.id)}>Mark resolved</button></article>)}</div>}
    </section>

    <div className="dashboard-content-grid account-control-grid">
      <section className="dashboard-panel profile-details-panel"><div className="dashboard-panel-heading"><div><h2>Profile and location</h2><p>Update your phone, address, or saved map point.</p></div><UserRound size={15} color="#7967dc" /></div>
        <div className="profile-edit-intro"><MapPin size={16} /><div><strong>Contact and home address</strong><span>Use precise device location or enter the address and postal code yourself. Review details before saving.</span></div></div>
        <form className="account-form-grid" onSubmit={saveProfile}>
          {([ ["phone", "Mobile phone"], ["addressLine1", "Address"], ["addressLine2", "Address line 2"], ["city", "City / locality"], ["region", "State / region"], ["postalCode", "Postal code"], ["country", "Country"], ["latitude", "Latitude"], ["longitude", "Longitude"] ] as const).map(([key, label]) => <label key={key}>{label}<input value={fields[key]} type={key === "latitude" || key === "longitude" ? "number" : "text"} step="any" onChange={(event) => { if (key === "postalCode") gpsPostalCode.current = ""; if (key === "latitude" || key === "longitude") setLocationAccuracy(null); setFields((state) => ({ ...state, [key]: event.target.value })); }} />{key === "postalCode" && postalLookupMessage(postalLookupState) && <small className={`postal-lookup-note ${postalLookupState}`}>{postalLookupMessage(postalLookupState)}</small>}</label>)}
          <div className="account-profile-actions">
            <button className="button button-light" type="button" disabled={locationBusy} onClick={currentLocation}><MapPin size={13} /> {locationBusy ? "Finding location…" : "Use current location"}</button>
            <button type="button" className="button button-light" disabled={locationBusy} onClick={() => void refreshAddressFromPin()}><MapPin size={13} /> Update address from map</button>
            <button className="button button-primary" disabled={busy}><Check size={13} /> {busy ? "Saving profile…" : "Save profile"}</button>
          </div>
        </form>
        {locationMessage && <p className="account-feedback" role="status">{locationMessage}</p>}
        {fields.latitude !== "" && fields.longitude !== "" && <div className="profile-location-map"><div><strong>Set your exact map point</strong><span className={`map-accuracy-pill ${locationAccuracy && locationAccuracy > 50 ? "is-approximate" : ""}`}>{locationAccuracy ? `GPS ±${Math.round(locationAccuracy)} m${locationAccuracy > 50 ? " · approximate" : ""}` : "Pin selected"}</span><a href={`https://www.google.com/maps/search/?api=1&query=${fields.latitude},${fields.longitude}`} target="_blank" rel="noreferrer">Open Google Maps</a></div><LocationMapPicker latitude={Number(fields.latitude)} longitude={Number(fields.longitude)} onSelect={(latitude, longitude) => { setLocationAccuracy(null); setFields((state) => ({ ...state, latitude: String(latitude), longitude: String(longitude) })); void refreshAddressFromPin(latitude, longitude); }} /></div>}
      </section>
      <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><h2>Verified name update</h2><p>Upload an ID document. OCR reads the printed name and uncertain scans go to admin review.</p></div><ShieldCheck size={15} color="#7967dc" /></div><form className="account-stack-form" onSubmit={saveName}><label>Current name<input value={profile.name || ""} disabled /></label><div className="name-read-field"><label htmlFor="account-name-from-id">Name read from ID<input id="account-name-from-id" required minLength={2} maxLength={100} value={proposedName} readOnly={!manualNameEdit} onChange={(event) => setProposedName(event.target.value)} placeholder={scanningName ? "Reading name from ID..." : nameScan?.recognizedName || "No name read yet"} /></label><div className="name-read-actions">{manualNameEdit ? <button type="button" className="button button-light small-action" disabled={!nameScan?.recognizedName} onClick={() => { setProposedName(nameScan?.recognizedName || ""); setManualNameEdit(false); }}>Use OCR name</button> : <button type="button" className="button button-light small-action" disabled={scanningName} onClick={() => setManualNameEdit(true)}>Edit for admin review</button>}</div><small>{manualNameEdit ? "Edited name will be sent to an administrator for manual review." : nameScan?.recognizedName ? "Name read from the document. Locked to prevent accidental edits." : "Upload an ID to read the name, or edit manually for administrator review."}</small></div><label>Identity document (PDF, JPG, PNG, WebP)<input required type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => { setPdfPassword(""); void scanNameDocument(event.target.files?.[0] || null); }} /></label>{identityDocument?.type === "application/pdf" && <div className="complaint-pdf-password"><label>PDF password, if required<input type="password" value={pdfPassword} onChange={(event) => setPdfPassword(event.target.value)} autoComplete="off" placeholder="Only used to read this PDF" /></label><button className="button button-secondary" type="button" disabled={scanningName} onClick={() => void scanNameDocument(identityDocument, pdfPassword)}>{scanningName ? "Scanning…" : "Scan PDF"}</button><small>Password is used temporarily for scanning and is never saved.</small></div>}{scanningName && <p className="form-privacy-note" role="status">Scanning the document for its printed name…</p>}{nameScan && <p className={`form-privacy-note ${nameScan.status === "READ" ? "name-scan-success" : "name-scan-review"}`} role="status">{nameScan.recognizedName ? <strong>OCR name: {nameScan.recognizedName}</strong> : nameScan.message}</p>}<p className="form-privacy-note">The document is encrypted for storage. OCR supplies the name. It stays locked unless you choose Edit name; edited or uncertain names go to administrator review.</p><button className="button button-primary" disabled={busy || scanningName}>{busy ? "Submitting…" : scanningName ? "Scanning document…" : "Submit name verification"}</button></form></section>
    </div>

    {view === "profile" && <div className="profile-media-grid"><ProfilePhotoPanel initialPhotoUrl={avatarUrl} onSave={saveAvatar} /><ProfileSignaturePanel initialSignatureUrl={signatureUrl} onSave={saveSignature} /></div>}

    <div className="dashboard-content-grid account-control-grid">
      <section className="dashboard-panel" id="security-password"><div className="dashboard-panel-heading"><div><h2>Password & sign-in</h2><p>Change your password to reset age-related risk points.</p></div><ShieldCheck size={15} color="#7967dc" /></div><form className="account-stack-form" onSubmit={changePassword}><label>Current password<input required type="password" autoComplete="current-password" value={password.currentPassword} onChange={(event) => setPassword((state) => ({ ...state, currentPassword: event.target.value }))} /></label><label>New password<input required minLength={10} type="password" autoComplete="new-password" value={password.newPassword} onChange={(event) => setPassword((state) => ({ ...state, newPassword: event.target.value }))} /></label><label>Confirm new password<input required minLength={10} type="password" autoComplete="new-password" value={password.confirm} onChange={(event) => setPassword((state) => ({ ...state, confirm: event.target.value }))} /></label><p className="form-privacy-note">At least 10 characters, with a letter and a number. Current password age: {risk.passwordAgeDays} days.</p><button className="button button-primary" disabled={busy}>Update password</button></form></section>
      <section className="dashboard-panel account-delete-panel"><div className="dashboard-panel-heading"><div><h2>Delete your account</h2><p>Remove your account and associated profile records from Foundly.</p></div><Trash2 size={15} color="#d85f66" /></div><form className="account-stack-form" onSubmit={deleteAccount}><label>Confirm with your password<input required type="password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} /></label><label className="consent-row"><input type="checkbox" checked={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.checked)} /><span>I understand this permanently removes my account and related records.</span></label><button className="button button-danger" disabled={busy || !deleteConfirm}>Delete account permanently</button></form></section>
    </div>
    <section className="dashboard-panel dashboard-wide-panel session-privacy-panel"><div className="dashboard-panel-heading"><div><h2>Sign-in and device privacy</h2><p>Last signed in {formatISTDateTime(profile.lastLoginAt) + " IST"} · current session device: {deviceLabel}</p></div><MapPin size={15} color="#7967dc" /></div><label className="consent-row"><input type="checkbox" checked={locationHistoryEnabled} onChange={(event) => void setLocationConsent(event.target.checked)} /><span>Opt in to save my precise location once per minute while this dashboard is open. Authorized admins can see these session samples. You can turn this off at any time.</span></label><p className="form-privacy-note">Last location sample: {lastLocationTime ? `${lastLocationTime} IST` : "None recorded"}. Your sign-in device label and server-observed IP are recorded for security audit. Browsers do not expose the computer account username.</p>{locationHistoryMessage && <p className="account-feedback" role="status">{locationHistoryMessage}</p>}</section>
    <SupportInbox userId={profile.id} />
    {message && <div className="account-global-message" role="status"><span>{message}</span><button aria-label="Dismiss message" onClick={() => setMessage("")}><X size={13} /></button></div>}
  </div>;
}
