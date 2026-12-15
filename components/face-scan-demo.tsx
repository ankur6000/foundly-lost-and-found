"use client";

import { ChangeEvent, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Camera, CheckCircle2, ImagePlus, LoaderCircle, ShieldCheck } from "lucide-react";
import { FaceClaimVerification } from "@/components/face-claim-verification";
import { listLocalDrafts, type LocalDraft } from "@/lib/local-first";
import { PHONE_COUNTRIES } from "@/lib/phone-countries";

type DemoResult = { capture: string } | null;
type LocalEnrolledMember = { email: string; name: string; phone: string; avatar: Blob | null };

function registeredPhoneFromValues(values: Record<string, unknown>) {
  const enteredPhone = typeof values.phone === "string" ? values.phone.trim() : "";
  const enteredDigits = enteredPhone.replace(/\D/g, "");
  if (enteredDigits.length < 7) return "";
  const countryIso = typeof values.phoneCountry === "string" ? values.phoneCountry : "IN";
  const dialDigits = (PHONE_COUNTRIES.find((country) => country.iso === countryIso)?.dialCode ?? "+91").replace(/\D/g, "");
  if (enteredPhone.startsWith("+") || (dialDigits && enteredDigits.startsWith(dialDigits) && enteredDigits.length > dialDigits.length + 6)) return `+${enteredDigits}`;
  return `+${dialDigits}${enteredDigits.replace(/^0+/, "")}`;
}

function enrolledMembersFromRecords(records: LocalDraft[]) {
  const members = new Map<string, LocalEnrolledMember>();
  for (const record of records) {
    const payload = record.payload as { values?: Record<string, unknown>; avatar?: unknown; localAccountActive?: unknown };
    const values = payload.values;
    if (!values || payload.localAccountActive !== true) continue;
    const email = typeof values.email === "string" ? values.email.trim().toLowerCase() : "";
    if (!email) continue;
    const candidate: LocalEnrolledMember = {
      email,
      name: typeof values.name === "string" && values.name.trim() ? values.name.trim() : email,
      phone: registeredPhoneFromValues(values),
      avatar: payload.avatar instanceof Blob ? payload.avatar : null,
    };
    const current = members.get(email);
    members.set(email, current ? { ...current, ...candidate, phone: candidate.phone || current.phone, avatar: candidate.avatar || current.avatar } : candidate);
  }
  return [...members.values()];
}

export function FaceScanDemo() {
  const [referencePhotoUrl, setReferencePhotoUrl] = useState("");
  const [source, setSource] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [registeredPhone, setRegisteredPhone] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [localAdministrator, setLocalAdministrator] = useState(false);
  const [showLocalMemberPicker, setShowLocalMemberPicker] = useState(false);
  const [localMembers, setLocalMembers] = useState<LocalEnrolledMember[]>([]);
  const [selectedMemberEmail, setSelectedMemberEmail] = useState("");
  const [switchingMember, setSwitchingMember] = useState(false);
  const [profileMessage, setProfileMessage] = useState("Looking for a saved profile photo on this account…");
  const [error, setError] = useState("");
  const [result, setResult] = useState<DemoResult>(null);

  useEffect(() => {
    let active = true;
    let createdUrl = "";
    async function loadSavedProfilePhoto() {
      try {
        const response = await fetch("/api/dashboard/overview", { cache: "no-store" });
        if (response.status === 401) {
          const enrolled = enrolledMembersFromRecords(await listLocalDrafts("registration"));
          if (active && enrolled.length) {
            setLocalMembers(enrolled);
            setSelectedMemberEmail(enrolled[0].email);
            setShowLocalMemberPicker(true);
            setProfileMessage("Choose your enrolled local account to continue with email OTP verification.");
            return;
          }
          throw new Error("Sign in with an enrolled member account or create a local account before testing email OTP.");
        }
        if (!response.ok) throw new Error("Sign in or select a reference photo to start the demo.");
        const overview = await response.json();
        setSignedIn(Boolean(overview.profile?.email));
        if (typeof overview.profile?.phone === "string") setRegisteredPhone(overview.profile.phone);
        if (overview.localMode && overview.profile?.role === "ADMIN") {
          const records = await listLocalDrafts("registration");
          const enrolled = enrolledMembersFromRecords(records).filter((member) => member.email !== String(overview.profile.email).toLowerCase());
          if (active) {
            setLocalAdministrator(true);
            setShowLocalMemberPicker(true);
            setLocalMembers(enrolled);
            setSelectedMemberEmail(enrolled[0]?.email ?? "");
            setProfileMessage(enrolled.length ? "Choose an enrolled local member to send the OTP to their registered email." : "No active local member registrations were found in this browser.");
          }
          return;
        }
        if (overview.localMode && overview.profile?.email) {
          const records = await listLocalDrafts("registration");
          const matchingRegistrations = records.filter((record) => {
            const values = (record.payload as { values?: Record<string, unknown> })?.values;
            return typeof values?.email === "string" && values.email.trim().toLowerCase() === String(overview.profile.email).trim().toLowerCase();
          });
          const registrationWithAvatar = matchingRegistrations.find((record) => (record.payload as { avatar?: unknown })?.avatar instanceof Blob);
          const avatar = (registrationWithAvatar?.payload as { avatar?: unknown } | undefined)?.avatar;
          const profileValues = matchingRegistrations.map((record) => (record.payload as { values?: Record<string, unknown> })?.values ?? {}).find((values) => registeredPhoneFromValues(values));
          if (profileValues) setRegisteredPhone(registeredPhoneFromValues(profileValues));
          if (avatar instanceof Blob) {
            createdUrl = URL.createObjectURL(avatar);
            if (active) { setReferencePhotoUrl(createdUrl); setSource("Saved local profile photo"); setProfileMessage("Using the profile photo saved in this browser."); }
            return;
          }
        } else if (overview.profile?.profilePhotoMime) {
          if (active) { setReferencePhotoUrl("/api/profile/media/avatar"); setSource("Saved account profile photo"); setProfileMessage("Using your saved profile photo. The comparison runs in this browser."); }
          return;
        }
        if (active) setProfileMessage("No saved profile photo was found. Select a clear reference photo below.");
      } catch (caught) {
        if (active) setProfileMessage(caught instanceof Error ? caught.message : "Select a clear reference photo below.");
      } finally {
        if (active) setLoadingProfile(false);
      }
    }
    void loadSavedProfilePhoto();
    return () => { active = false; if (createdUrl) URL.revokeObjectURL(createdUrl); };
  }, []);

  useEffect(() => () => {
    if (referencePhotoUrl.startsWith("blob:")) URL.revokeObjectURL(referencePhotoUrl);
  }, [referencePhotoUrl]);

  function chooseReferencePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 4 * 1024 * 1024) {
      setError("Choose a JPG, PNG, or WebP image under 4 MB.");
      return;
    }
    setError(""); setResult(null);
    setReferencePhotoUrl(URL.createObjectURL(file));
    setSource(file.name);
    setProfileMessage("Reference photo selected. It stays in this browser for this demo.");
  }

  async function continueAsSelectedMember() {
    const member = localMembers.find((candidate) => candidate.email === selectedMemberEmail);
    if (!member) { setError("Select an enrolled local member first."); return; }
    if (!member.avatar) { setError("This member has no saved profile photo. Add one from the member profile before testing the face scan."); return; }
    if (member.phone.replace(/\D/g, "").slice(-10).length !== 10) { setError("This member has no valid 10-digit mobile number. Update the member profile before requesting a protected OTP PDF."); return; }
    setSwitchingMember(true);
    setError("");
    try {
      const response = await fetch("/api/auth/local-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: member.email, name: member.name }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not open the selected local member session.");
      window.location.assign("/face-scan-demo");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open the selected local member session.");
      setSwitchingMember(false);
    }
  }

  return <main className="face-demo-page">
    <header className="face-demo-top"><Link href="/dashboard"><ArrowLeft size={15} /> Back to dashboard</Link><Link className="brand" href="/"><span className="brand-mark">F</span>foundly</Link><span>LOCAL FACE SCAN DEMO</span></header>
    <section className="face-demo-hero">
      <span className="eyebrow"><i className="eyebrow-dot" /> CAMERA CHECK · BROWSER ONLY</span>
      <h1>Test your face scan.</h1>
      <p>Verify your registered email with a one-time code, then compare the saved reference photo with the live camera. The face comparison remains a browser-only demo.</p>
    </section>
    <section className="face-demo-grid">
      <article className="face-demo-reference dashboard-panel">
        <div className="dashboard-panel-heading"><div><h2>Reference photo</h2><p>{profileMessage}</p></div><ImagePlus size={17} color="#7056e8" /></div>
        {showLocalMemberPicker ? <div className="face-demo-member-switch">
          <p>{localAdministrator ? "Choose a member already enrolled in this browser. Foundly will switch this local demo session to that member so the OTP targets their registered email. Sign in to the admin console again when you finish testing." : "Choose your enrolled account saved in this browser. Foundly will open its local member session so the OTP targets the registered email."}</p>
          {localMembers.length ? <>
            <label className="auth-field">Enrolled local member<select value={selectedMemberEmail} onChange={(event) => setSelectedMemberEmail(event.target.value)}>{localMembers.map((member) => <option value={member.email} key={member.email}>{member.name} - {member.email}</option>)}</select></label>
            {localMembers.find((member) => member.email === selectedMemberEmail)?.phone && <small>Registered phone: {localMembers.find((member) => member.email === selectedMemberEmail)?.phone}</small>}
            <button type="button" className="button button-primary" onClick={() => void continueAsSelectedMember()} disabled={switchingMember || !selectedMemberEmail}>{switchingMember ? <><LoaderCircle className="spin" size={13} /> Opening member demo…</> : <><ShieldCheck size={13} /> Continue as this member</>}</button>
          </> : <Link className="button button-light" href="/login">Sign in as an enrolled member</Link>}
        </div> : <>
          {referencePhotoUrl ? <img className="face-demo-reference-image" src={referencePhotoUrl} alt="Selected face reference" /> : <div className="face-demo-empty"><Camera size={26} /><span>Choose a clear, front-facing face photo</span></div>}
          <label className="button button-light face-demo-upload"><ImagePlus size={14} /> Choose reference photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseReferencePhoto} /></label>
          {source && <small className="face-demo-source">{source}</small>}
        </>}
        {loadingProfile && <small className="face-demo-loading"><LoaderCircle className="spin" size={12} /> Checking your saved profile</small>}
      </article>
      <article className="face-demo-scan dashboard-panel">
        <div className="dashboard-panel-heading"><div><h2>Live camera scan</h2><p>Use good lighting and keep only one face in view.</p></div><ShieldCheck size={17} color="#7056e8" /></div>
        {showLocalMemberPicker ? <div className="face-demo-empty"><ShieldCheck size={23} /><span>Switch to an enrolled member to request the email OTP and start the scan.</span></div> : <FaceClaimVerification profilePhotoAvailable={Boolean(referencePhotoUrl)} profilePhotoUrl={referencePhotoUrl} localPreview requireEmailOtp registeredPhone={registeredPhone} onVerified={(_token, _similarity, capture) => setResult({ capture })} onReset={() => setResult(null)} />}
      </article>
    </section>
    {!signedIn && !showLocalMemberPicker && !loadingProfile && <p className="face-demo-signin-note">Sign in with the enrolled member account to receive an OTP at its registered email. <Link href="/login">Member sign in</Link></p>}
    {error && <p className="face-demo-error" role="alert">{error}</p>}
    {result && <section className="face-demo-result" role="status"><CheckCircle2 size={19} /><div><strong>Profile photo matched</strong><span>Preview only. This result is not saved to a claim or account.</span></div><img src={result.capture} alt="Camera capture from the successful local demo" /></section>}
    <p className="face-demo-privacy"><ShieldCheck size={14} /> The reference photo and camera frames are processed in your browser. This demo does not submit a claim, store a face template, or send images to Foundly’s server.</p>
  </main>;
}
