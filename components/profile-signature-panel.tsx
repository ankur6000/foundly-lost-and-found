"use client";

import { PointerEvent, useEffect, useRef, useState } from "react";
import { FileSignature, PenLine, RotateCcw, Save, Upload } from "lucide-react";
import { extractSignatureImage } from "@/lib/signature-client";

type Props = {
  initialSignatureUrl?: string | null;
  onSave: (signature: Blob) => Promise<string | void>;
};

export function ProfileSignaturePanel({ initialSignatureUrl, onSave }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hasInkRef = useRef(false);
  const candidateUrlRef = useRef("");
  const ownedSavedUrlRef = useRef("");
  const [savedUrl, setSavedUrl] = useState(initialSignatureUrl || "");
  const [candidate, setCandidate] = useState<Blob | null>(null);
  const [candidateUrl, setCandidateUrl] = useState("");
  const [mode, setMode] = useState<"draw" | "upload">("draw");
  const [editing, setEditing] = useState(!initialSignatureUrl);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    if (editingRef.current) return;
    setSavedUrl(initialSignatureUrl || "");
    if (!initialSignatureUrl) { setEditing(true); return; }
    if (ownedSavedUrlRef.current && ownedSavedUrlRef.current !== initialSignatureUrl) URL.revokeObjectURL(ownedSavedUrlRef.current);
    ownedSavedUrlRef.current = "";
    let cancelled = false;
    void extractSignatureImage(initialSignatureUrl).then((ink) => {
      if (cancelled || editingRef.current) return;
      const preview = URL.createObjectURL(ink);
      ownedSavedUrlRef.current = preview;
      setSavedUrl(preview);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [initialSignatureUrl]);

  useEffect(() => () => {
    if (candidateUrlRef.current) URL.revokeObjectURL(candidateUrlRef.current);
    if (ownedSavedUrlRef.current) URL.revokeObjectURL(ownedSavedUrlRef.current);
  }, []);

  function setCandidateBlob(blob: Blob) {
    if (candidateUrlRef.current) URL.revokeObjectURL(candidateUrlRef.current);
    const url = URL.createObjectURL(blob);
    candidateUrlRef.current = url;
    setCandidate(blob);
    setCandidateUrl(url);
  }

  function canvasPoint(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * canvas.width / rect.width, y: (event.clientY - rect.top) * canvas.height / rect.height };
  }

  function startDrawing(event: PointerEvent<HTMLCanvasElement>) {
    if (mode !== "draw") return;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    canvas.setPointerCapture(event.pointerId);
    hasInkRef.current = true;
    const point = canvasPoint(event);
    context.beginPath();
    context.moveTo(point.x, point.y);
  }

  function continueDrawing(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (mode !== "draw" || !hasInkRef.current || !context) return;
    const point = canvasPoint(event);
    context.lineWidth = 4;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#000000";
    context.lineTo(point.x, point.y);
    context.stroke();
  }

  function clearDrawing() {
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    hasInkRef.current = false;
    setFeedback("");
  }

  async function chooseUpload(file?: File) {
    if (!file) return;
    setFeedback("");
    if (file.size > 1_000_000) { setFeedback("Choose a signature image up to 1 MB."); return; }
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { setFeedback("Use a PNG, JPG, or WebP signature image."); return; }
    try { setCandidateBlob(await extractSignatureImage(file)); }
    catch (error) { setFeedback(error instanceof Error ? error.message : "No signature ink was detected. Choose a clearer image."); }
  }

  async function saveSignature() {
    setBusy(true);
    setFeedback("");
    try {
      let ink = candidate;
      if (mode === "draw") {
        if (!hasInkRef.current || !canvasRef.current) throw new Error("Draw your signature before saving it.");
        const source = await new Promise<Blob>((resolve, reject) => canvasRef.current?.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The signature drawing could not be read.")), "image/png"));
        ink = await extractSignatureImage(source);
      }
      if (!ink) throw new Error("Upload a signature image or draw your signature first.");
      const returnedUrl = await onSave(ink);
      const previewUrl = returnedUrl || candidateUrlRef.current || URL.createObjectURL(ink);
      ownedSavedUrlRef.current = returnedUrl ? "" : previewUrl;
      setSavedUrl(previewUrl);
      setEditing(false);
      setCandidate(null);
      setCandidateUrl("");
      candidateUrlRef.current = "";
      setFeedback("Signature extracted and saved to your profile.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Signature could not be saved.");
    } finally { setBusy(false); }
  }

  function cancelEdit() {
    if (candidateUrlRef.current) URL.revokeObjectURL(candidateUrlRef.current);
    candidateUrlRef.current = "";
    setCandidate(null);
    setCandidateUrl("");
    setEditing(false);
    setFeedback("");
    clearDrawing();
  }

  return <section className="dashboard-panel dashboard-wide-panel profile-signature-panel">
    <div className="dashboard-panel-heading"><div><h2>Profile signature</h2><p>Preview your extracted signature mark and replace it whenever needed.</p></div><FileSignature size={17} color="#7967dc" /></div>
    {savedUrl ? <div className="profile-signature-saved"><div className="profile-signature-image"><img src={savedUrl} alt="Your saved extracted signature" /></div><div className="profile-signature-copy"><span className="status-badge confirmed">SIGNATURE ON FILE</span><strong>Clean ink preview</strong><small>Stored with your profile and available for private Foundly documents.</small></div>{!editing && <button className="button button-light small-action" type="button" onClick={() => { setEditing(true); setFeedback(""); }}><PenLine size={13} /> Replace signature</button>}</div> : <div className="profile-signature-empty"><FileSignature size={20} /><div><strong>No profile signature yet</strong><span>Draw one below or upload a clear signature image.</span></div></div>}
    {editing && <div className="profile-signature-editor">
      <div className="profile-signature-mode" role="tablist" aria-label="Signature entry method"><button type="button" role="tab" aria-selected={mode === "draw"} className={mode === "draw" ? "active" : ""} onClick={() => { setMode("draw"); setFeedback(""); }}><PenLine size={13} /> Draw signature</button><button type="button" role="tab" aria-selected={mode === "upload"} className={mode === "upload" ? "active" : ""} onClick={() => { setMode("upload"); setFeedback(""); }}><Upload size={13} /> Upload image</button></div>
      {mode === "draw" ? <div className="profile-signature-pad-wrap"><canvas ref={canvasRef} className="profile-signature-pad" width={900} height={240} onPointerDown={startDrawing} onPointerMove={continueDrawing} onPointerUp={() => {}} onPointerCancel={() => {}} aria-label="Draw your profile signature" /><span>Use your finger, mouse, or stylus</span><button type="button" className="profile-signature-clear" onClick={clearDrawing}><RotateCcw size={12} /> Clear</button></div> : <label className="profile-signature-upload"><Upload size={17} /><strong>{candidate ? "Signature extracted" : "Choose a signature image"}</strong><span>PNG, JPG, or WebP · up to 1 MB</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void chooseUpload(event.target.files?.[0])} />{candidateUrl && <img src={candidateUrl} alt="Extracted signature preview" />}</label>}
      {mode === "draw" && candidateUrl && <div className="profile-signature-candidate"><span>EXTRACTED PREVIEW</span><img src={candidateUrl} alt="Extracted signature preview" /></div>}
      {feedback && <p className={feedback.startsWith("Signature extracted") ? "account-feedback" : "auth-error"} role="status">{feedback}</p>}
      <div className="profile-signature-actions"><button className="button button-primary" type="button" onClick={() => void saveSignature()} disabled={busy || (mode === "upload" && !candidate)}>{busy ? "Saving signature…" : <><Save size={13} /> Save profile signature</>}</button>{savedUrl && <button className="button button-quiet" type="button" onClick={cancelEdit} disabled={busy}>Cancel</button>}</div>
    </div>}
  </section>;
}
