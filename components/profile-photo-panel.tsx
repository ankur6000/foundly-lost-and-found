"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, ImagePlus, LoaderCircle, RotateCcw, Upload } from "lucide-react";

type Props = {
  initialPhotoUrl?: string | null;
  onSave: (photo: File) => Promise<string | void>;
};

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Private profile photo editor shared by browser-local and database accounts. */
export function ProfilePhotoPanel({ initialPhotoUrl, onSave }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [photoUrl, setPhotoUrl] = useState(initialPhotoUrl || "");
  const [candidate, setCandidate] = useState<File | null>(null);
  const [candidateUrl, setCandidateUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    setPhotoUrl(initialPhotoUrl || "");
  }, [initialPhotoUrl]);

  useEffect(() => {
    if (!candidate) {
      setCandidateUrl("");
      return;
    }
    const url = URL.createObjectURL(candidate);
    setCandidateUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [candidate]);

  async function choosePhoto(file?: File) {
    if (!file) return;
    setFeedback("");
    if (!ACCEPTED_TYPES.has(file.type)) {
      setFeedback("Choose a JPG, PNG, or WebP profile photo.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setFeedback("Choose a profile photo smaller than 4 MB.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setCandidate(file);
  }

  async function save() {
    if (!candidate || busy) return;
    setBusy(true);
    setFeedback("");
    try {
      const nextUrl = await onSave(candidate);
      if (nextUrl) setPhotoUrl(nextUrl);
      setCandidate(null);
      if (inputRef.current) inputRef.current.value = "";
      setFeedback("Profile photo updated successfully.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Profile photo could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const displayedUrl = candidateUrl || photoUrl;
  return <section className="dashboard-panel dashboard-wide-panel profile-photo-panel">
    <div className="dashboard-panel-heading">
      <div><h2>Profile photo</h2><p>Choose a clear photo so other members can recognize you during a verified handoff.</p></div>
      <Camera size={16} color="#7967dc" />
    </div>
    <div className="profile-photo-editor">
      <div className="profile-photo-preview" aria-label={displayedUrl ? "Profile photo preview" : "No profile photo added"}>
        {displayedUrl ? <img src={displayedUrl} alt="Profile preview" /> : <span><ImagePlus size={28} /><small>No photo yet</small></span>}
        {candidate && <i>PREVIEW</i>}
      </div>
      <div className="profile-photo-controls">
        <strong>{candidate ? candidate.name : photoUrl ? "Your current profile photo" : "Add a profile photo"}</strong>
        <p>JPG, PNG, or WebP · up to 4 MB. Your photo is private to your account and approved handoff records.</p>
        <input ref={inputRef} className="profile-photo-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void choosePhoto(event.target.files?.[0])} />
        <div className="profile-photo-actions">
          <button type="button" className="button button-light" onClick={() => inputRef.current?.click()} disabled={busy}><Upload size={13} /> {photoUrl ? "Choose a new photo" : "Select photo"}</button>
          {candidate && <button type="button" className="button button-light" onClick={() => { setCandidate(null); if (inputRef.current) inputRef.current.value = ""; }} disabled={busy}><RotateCcw size={13} /> Cancel</button>}
          {candidate && <button type="button" className="button button-primary" onClick={() => void save()} disabled={busy}>{busy ? <><LoaderCircle className="spin" size={13} /> Saving…</> : <><Check size={13} /> Save photo</>}</button>}
        </div>
        {feedback && <p className="account-feedback" role="status">{feedback}</p>}
      </div>
    </div>
  </section>;
}
