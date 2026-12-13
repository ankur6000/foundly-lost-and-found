"use client";

import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { AlertCircle, ArrowRight, Check, ImagePlus, LoaderCircle, LockKeyhole, MapPin, ScanSearch, ShieldCheck, Sparkles, X } from "lucide-react";

export type ReportType = "LOST" | "FOUND";

function announceReportUpdate() {
  window.dispatchEvent(new Event("foundly:item-report-updated"));
  try {
    const channel = new BroadcastChannel("foundly-community-sync");
    channel.postMessage({ type: "item-report-updated" });
    channel.close();
  } catch { /* The current tab still receives the local event. */ }
}

type ImageAnalysis = {
  category: string;
  brand: string | null;
  color: string | null;
  distinguishingMarks: string[];
  condition: string | null;
  publicDescription: string;
};

type AnalyzeResponse = {
  analysis: ImageAnalysis;
  maskedImageDataUrl: string;
  fallbackMaskApplied: boolean;
  analysisToken: string;
};

type ScannedReport = ImageAnalysis & Pick<AnalyzeResponse, "maskedImageDataUrl" | "fallbackMaskApplied" | "analysisToken">;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function SmartUploadModal({ initialType, onClose, onPublished }: { initialType: ReportType; onClose: () => void; onPublished?: () => void }) {
  const [type, setType] = useState<ReportType>(initialType);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [location, setLocation] = useState("");
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationSource, setLocationSource] = useState<"DEVICE" | "MANUAL" | null>(null);
  const [locationMessage, setLocationMessage] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [description, setDescription] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Personal items");
  const [customCategory, setCustomCategory] = useState("");
  const [modelNumber, setModelNumber] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [privateHints, setPrivateHints] = useState("");
  const [claimRequirements, setClaimRequirements] = useState<string[]>([]);
  const [analysis, setAnalysis] = useState<ScannedReport | null>(null);
  const [published, setPublished] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape" && !loading) onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [loading, onClose]);

  function chooseFile(nextFile?: File) {
    setError("");
    setAnalysis(null);
    if (!nextFile) return;
    if (!nextFile.type.startsWith("image/")) {
      setError("Choose a photo in JPG, PNG, or WebP format.");
      return;
    }
    if (nextFile.size > MAX_IMAGE_BYTES) {
      setError("This photo is larger than 8 MB. Choose a smaller image.");
      return;
    }
    setFile(nextFile);
    setPreview(URL.createObjectURL(nextFile));
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    chooseFile(event.target.files?.[0]);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    chooseFile(event.dataTransfer.files?.[0]);
  }

  function useCurrentLocation() {
    setLocationMessage("");
    if (!navigator.geolocation) { setLocationMessage("Location is unavailable. You can enter a place manually."); return; }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setCoordinates({ latitude: coords.latitude, longitude: coords.longitude }); setLocationSource("DEVICE"); setLocationMessage("Coordinates saved with your report. The map preview loads OpenStreetMap."); },
      () => setLocationMessage("Location permission was not granted. Enter the place manually if you prefer."),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  async function analyzeImage() {
    if (!file) { setError("Add a photo first so the AI can look for useful details."); return; }
    setError("");
    setLoading(true);
    try {
      const formData = new FormData();
      formData.set("image", file);
      const response = await fetch("/api/analyze-image", { method: "POST", body: formData });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error ?? "The image scan could not be completed. Try again in a moment.");
      setAnalysis({ ...data.analysis, maskedImageDataUrl: data.maskedImageDataUrl, fallbackMaskApplied: data.fallbackMaskApplied, analysisToken: data.analysisToken });
      setCategory(data.analysis.category);
      setDescription(data.analysis.publicDescription ?? "");
      setTitle([data.analysis.brand, data.analysis.category].filter(Boolean).join(" ").slice(0, 120));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image scan could not be completed. Try again in a moment.");
    } finally { setLoading(false); }
  }
  async function publishReport() {
    if (!analysis) return;
    setLoading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.set("type", type);
      formData.set("title", title);
      formData.set("description", description);
      formData.set("category", category === "OTHER" ? customCategory : category);
      formData.set("brand", analysis.brand ?? "");
      formData.set("color", analysis.color ?? "");
      formData.set("condition", analysis.condition ?? "");
      formData.set("modelNumber", modelNumber);
      formData.set("serialNumber", serialNumber);
      formData.set("privateHints", privateHints);
      formData.set("claimRequirements", JSON.stringify(claimRequirements));
      formData.set("distinguishingMarks", JSON.stringify(analysis.distinguishingMarks));
      formData.set("locationLabel", location);
      formData.set("eventDate", eventDate);
      formData.set("latitude", coordinates ? String(coordinates.latitude) : "");
      formData.set("longitude", coordinates ? String(coordinates.longitude) : "");
      formData.set("locationSource", locationSource ?? (location ? "MANUAL" : ""));
      formData.set("analysisToken", analysis.analysisToken);
      const response = await fetch("/api/items", { method: "POST", body: formData });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "The report could not be published.");
      announceReportUpdate();
      setPublished(true);
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : "The report could not be published.";
      setError(reason);
    } finally {
      setLoading(false);
    }
  }

  const fields = analysis ? [analysis.category, analysis.color, analysis.brand, analysis.condition, ...analysis.distinguishingMarks].filter(Boolean) : [];

  return (
    <motion.div className="dialog-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget && !loading) onClose(); }}>
      <motion.section className="upload-dialog" role="dialog" aria-modal="true" aria-labelledby="upload-title" initial={{ opacity: 0, y: 22, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 18, scale: 0.98 }} transition={{ duration: 0.22 }}>
        <div className="dialog-head">
          <div><h2 id="upload-title">Let&apos;s start with the details</h2><p>Share a photo and Foundly will look for helpful clues.</p></div>
          <button className="icon-button" onClick={onClose} disabled={loading} aria-label="Close report form"><X size={17} /></button>
        </div>
        <div className="dialog-content">
          {published ? <div className="publish-success"><span><Check size={20} /></span><h3>Your report is live.</h3><p>{`${title} has been saved to your Foundly account. We&apos;ll show report updates and possible matches in your dashboard.`}</p>{onPublished ? <button className="button button-primary" type="button" onClick={onPublished}>Review my reports <ArrowRight size={14} /></button> : <Link className="button button-primary" href="/dashboard" onClick={onClose}>Open my dashboard <ArrowRight size={14} /></Link>}</div> : <>
          <span className="upload-label">What are you reporting?</span>
          <div className="type-switch" role="group" aria-label="Report type">
            <button className={`type-option ${type === "LOST" ? "selected" : ""}`} onClick={() => setType("LOST")} aria-pressed={type === "LOST"}>I lost something</button>
            <button className={`type-option ${type === "FOUND" ? "selected" : ""}`} onClick={() => setType("FOUND")} aria-pressed={type === "FOUND"}>I found something</button>
          </div>
<span className="upload-label">Add a clear photo</span>
          <div className={`dropzone ${dragging ? "dragging" : ""} ${preview ? "has-image" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
            <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose an item photo" onChange={onInputChange} />
            {preview ? <>
              <img className="preview-image" src={analysis?.maskedImageDataUrl ?? preview} alt={analysis ? "Privacy masked item preview" : "Selected item preview"} />
              <div className="preview-overlay"><button className="preview-action" type="button" onClick={() => inputRef.current?.click()}>Change photo</button></div>
            </> : <div className="drop-copy"><div className="drop-icon"><ImagePlus size={21} /></div><strong>Drop a photo here, or browse</strong><span>JPG, PNG or WebP · up to 8 MB</span></div>}
          </div>

          <div className="form-grid">
            <div className="field full"><label htmlFor="report-title">Item name</label><input id="report-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="A short name to help recognize it" /></div>
            <div className="field"><label htmlFor="report-category">Item category</label><select id="report-category" value={category === "OTHER" || !["Wallets", "Keys", "Electronics", "Identity documents", "Pets", "Luggage", "Clothing", "Books", "Personal items"].includes(category) ? "OTHER" : category} onChange={(event) => setCategory(event.target.value)}><option>Personal items</option><option>Wallets</option><option>Keys</option><option>Electronics</option><option>Identity documents</option><option>Pets</option><option>Luggage</option><option>Clothing</option><option>Books</option><option value="OTHER">Other</option></select></div>
            {(category === "OTHER" || !["Wallets", "Keys", "Electronics", "Identity documents", "Pets", "Luggage", "Clothing", "Books", "Personal items"].includes(category)) && <div className="field"><label htmlFor="report-custom-category">Custom item type</label><input id="report-custom-category" value={customCategory || (category !== "OTHER" ? category : "")} onChange={(event) => { setCategory("OTHER"); setCustomCategory(event.target.value); }} maxLength={80} placeholder="Name the item category" /></div>}
            <div className="field"><label htmlFor="report-model">Model / make <small>Optional</small></label><input id="report-model" value={modelNumber} onChange={(event) => setModelNumber(event.target.value)} maxLength={120} placeholder="e.g. WH-1000XM5" /></div>
            <div className="field"><label htmlFor="report-serial">Serial number <small>Private</small></label><input id="report-serial" value={serialNumber} onChange={(event) => setSerialNumber(event.target.value)} maxLength={180} autoComplete="off" placeholder="Encrypted on the server after publishing" /></div>
            <div className="field"><label htmlFor="report-location">Where did it happen?</label><input id="report-location" value={location} onChange={(event) => { const value = event.target.value; setLocation(value); setLocationSource(coordinates ? "DEVICE" : value.trim() ? "MANUAL" : null); }} placeholder="Park, station, neighborhood…" /></div>
            <div className="field"><label htmlFor="report-date">When?</label><input id="report-date" type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} /></div>
            <div className="location-picker full"><div><div><strong><MapPin size={13} /> Item location</strong><span>{coordinates ? `${coordinates.latitude.toFixed(4)}, ${coordinates.longitude.toFixed(4)} · device` : location ? "Manual place selected" : "Choose GPS or enter a place"}</span></div><button type="button" onClick={useCurrentLocation}><MapPin size={12} /> Use current location</button></div>
              {locationMessage && <p>{locationMessage}</p>}
              {coordinates && <iframe title="Selected report location map" loading="lazy" referrerPolicy="no-referrer" src={`https://www.openstreetmap.org/export/embed.html?bbox=${coordinates.longitude - 0.008},${coordinates.latitude - 0.006},${coordinates.longitude + 0.008},${coordinates.latitude + 0.006}&layer=mapnik&marker=${coordinates.latitude},${coordinates.longitude}`} />}
            </div>
            <div className="field full"><label htmlFor="report-description">Anything else you remember?</label><textarea id="report-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="A few details can help the right person recognize it." /></div>
            <fieldset className="field full claim-requirement-field"><legend>What evidence should a claimant provide?</legend><div>{[["purchase_proof", "Proof of purchase"], ["serial_number", "Serial / model detail"], ["private_description", "Private description"], ["original_packaging", "Original packaging"], ["photo_proof", "A photo showing a unique detail"]].map(([value, label]) => <label className="consent-row" key={value}><input type="checkbox" checked={claimRequirements.includes(value)} onChange={(event) => setClaimRequirements((current) => event.target.checked ? [...current, value] : current.filter((entry) => entry !== value))} /><span>{label}</span></label>)}</div></fieldset>
            <div className="field full"><label htmlFor="report-private-hints">Private ownership hints <small>Never shown on the public listing</small></label><textarea id="report-private-hints" value={privateHints} onChange={(event) => setPrivateHints(event.target.value)} maxLength={1000} placeholder="A hidden mark, contents, or exact serial detail that can help verify the true owner." /></div>
          </div>

          <div className="privacy-note"><LockKeyhole size={14} /><span>AI checks the photo for item details and visible text. Sensitive text stays private; the public preview is masked before it is returned.</span></div>

          {error && <p className="error-message" role="alert"><AlertCircle size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />{error}</p>}

          <AnimatePresence>
            {analysis && <motion.div className="scan-result" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}>
              <div className="result-head"><strong>AI scan ready to review</strong><span><Check size={13} /> Details found</span></div>
              <div className="result-body">
                <p className="result-description">{analysis.publicDescription}</p>
                <div className="result-tags">{fields.map((tag, index) => <span className="result-tag" key={`${tag}-${index}`}>{tag}</span>)}</div>
                <img className="result-masked" src={analysis.maskedImageDataUrl} alt="Masked public version of the item photo" />
                <div className="privacy-note"><ShieldCheck size={14} /><span>{analysis.fallbackMaskApplied ? "A broad privacy blur was used because sensitive text could not be safely isolated." : "Sensitive text is excluded from this preview and response."}</span></div>
              </div>
            </motion.div>}
          </AnimatePresence>

          {error.startsWith("Sign in") && <p className="account-required">Publishing requires an account. <Link href="/login">Sign in to publish your report</Link>.</p>}
          <div className="dialog-actions">
            <button className="button button-quiet" onClick={onClose} disabled={loading}>Cancel</button>
            {analysis ? <button className="button button-primary" onClick={publishReport} disabled={loading || !title.trim() || description.trim().length < 8}>{loading ? <><LoaderCircle className="spin" size={15} /> Publishing…</> : <>Publish report <ArrowRight size={14} /></>}</button> : <button className="button button-primary" onClick={analyzeImage} disabled={loading || !file}>
              {loading ? <><LoaderCircle className="spin" size={15} /> Scanning securely…</> : <><ScanSearch size={15} /> Analyze photo <ArrowRight size={14} /></>}
            </button>}
          </div>
          <p className="privacy-note"><Sparkles size={13} /><span>This first step prepares a safe, editable report preview. You can review the AI-suggested details before publishing.</span></p>
          </>}
        </div>
      </motion.section>
      <style jsx>{`.spin { animation: spin 1s linear infinite; } @keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </motion.div>
  );
}


