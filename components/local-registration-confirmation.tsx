"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, Footprints, LoaderCircle, Printer, ShieldCheck } from "lucide-react";
import { ConnectivityStatus } from "@/components/connectivity-status";
import { deleteLocalDraft, getLocalDraft as readDraft, saveLocalDraft, type LocalDraft } from "@/lib/local-first";
import { downloadLocalRegistrationPdf, type LocalRegistrationPayload } from "@/lib/local-registration-pdf";
import { extractSignatureImage } from "@/lib/signature-client";
import { flagForIso, PHONE_COUNTRIES } from "@/lib/phone-countries";
import { formatISTDateTime } from "@/lib/time-format";

function value(input?: string) { return input?.trim() || "Not provided"; }

function LocalPreview({ image, dataUrl, alt }: { image?: Blob; dataUrl?: string; alt: string }) {
  const [source, setSource] = useState(dataUrl || "");
  useEffect(() => {
    if (dataUrl) { setSource(dataUrl); return; }
    if (!image) { setSource(""); return; }
    const url = URL.createObjectURL(image); setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [image, dataUrl]);
  return source ? <img src={source} alt={alt} /> : <div className="registration-media-placeholder">No profile media was supplied</div>;
}

function LocalSignaturePreview({ image, dataUrl }: { image?: Blob; dataUrl?: string }) {
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    const input = dataUrl || image;
    if (!input) { setSource(""); setError(""); return; }
    setSource(""); setError("");
    void extractSignatureImage(input).then((extracted) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(extracted);
      setSource(objectUrl);
    }).catch(() => { if (active) setError("Could not isolate signature ink. Upload a clearer image."); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [image, dataUrl]);

  if (error) return <div className="registration-media-placeholder">{error}</div>;
  if (!source) return <div className="registration-media-placeholder signature-processing" role="status">Extracting black-ink signature…</div>;
  return <div className="registration-signature-stage"><img className="registration-signature-image signature-ink-reveal" src={source} alt="Extracted black-ink profile signature" /></div>;
}

export function LocalRegistrationConfirmation() {
  const [record, setRecord] = useState<LocalDraft<LocalRegistrationPayload> | null>(null);
  const [hasReport, setHasReport] = useState(false);
  const [loading, setLoading] = useState(true);
  const [makingPdf, setMakingPdf] = useState(false);
  const [error, setError] = useState("");
  const automaticPdfRecord = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void readDraft<LocalRegistrationPayload>("registration-pending").then(async (stored) => {
      if (!stored) return;
      let next = stored;
      if (!/^FDY-LOCAL-[A-Z0-9]{8}$/.test(stored.payload.localReference ?? "")) {
        const reference = `FDY-LOCAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        next = await saveLocalDraft("registration-pending", "registration", { ...stored.payload, localReference: reference });
      }
      if (active) setRecord(next);
    }).catch(() => { if (active) setError("Could not read the registration draft saved on this device."); })
      .finally(() => { if (active) setLoading(false); });
    void readDraft("item-report-pending").then((draft) => { if (active) setHasReport(Boolean(draft)); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!record || automaticPdfRecord.current === record.id) return;
    automaticPdfRecord.current = record.id;
    setMakingPdf(true);
    void downloadLocalRegistrationPdf(record)
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not generate the local PDF receipt."))
      .finally(() => setMakingPdf(false));
  }, [record]);

  async function downloadPdf() {
    if (!record) return;
    setMakingPdf(true); setError("");
    try { await downloadLocalRegistrationPdf(record); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not generate the local PDF receipt."); }
    finally { setMakingPdf(false); }
  }
  async function clearLocalCopy() {
    if (!window.confirm("Delete the saved registration draft and its local confirmation reference from this browser?")) return;
    await deleteLocalDraft("registration-pending"); setRecord(null);
  }

  if (loading) return <main className="registration-confirmation-page"><div className="dashboard-loading"><LoaderCircle className="spin" size={18} /> Loading the local receipt…</div></main>;
  if (!record) return <main className="registration-confirmation-page"><section className="registration-confirmation-intro"><p className="section-kicker">LOCAL REGISTRATION</p><h1>No saved registration found.</h1><p>{error || "Create an account while this browser is offline to save the registration details locally."}</p><Link className="button button-primary" href="/register">Return to registration</Link></section></main>;

  const profile = record.payload.values;
  const reference = /^FDY-LOCAL-[A-Z0-9]{8}$/.test(record.payload.localReference ?? "") ? record.payload.localReference! : "FDY-LOCAL";
  const country = PHONE_COUNTRIES.find((entry) => entry.iso === profile.phoneCountry);
  const phone = profile.phone ? `${country ? flagForIso(country.iso) : ""} ${country?.dialCode || ""} ${profile.phone}`.trim() : "Not provided";
  const address = [profile.addressLine1, profile.addressLine2, profile.city, profile.region, profile.postalCode, profile.country].filter(Boolean).join(", ");

  return <main className="registration-confirmation-page local-registration-confirmation">
    <header className="registration-confirmation-top"><Link className="brand" href="/"><span className="brand-mark"><Footprints size={19} /></span>foundly</Link><Link href="/register">Back to signup</Link></header>
    <section className="registration-confirmation-intro"><span><ShieldCheck size={17} /></span><p className="section-kicker">LOCAL REGISTRATION RECEIPT</p><h1>{record.payload.localAccountActive ? "Your local demo account is active." : "Your details are saved on this device."}</h1><p>{record.payload.localAccountActive ? "You can use the member dashboard in this browser. This local demo profile is not shared with a connected database or other devices." : "This is a saved signup draft, not an active account. You can download a two-page PDF and finish activation when the database is connected."}</p>{record.payload.emailStatus === "SENT" && <p className="local-draft-note">Your registration confirmation PDF was emailed to {value(profile.email)}.</p>}{record.payload.emailStatus === "FAILED" && <p className="auth-error" role="status">The account is active locally, but the registration email could not be sent. {record.payload.emailReason || "Check the Gmail settings and try again."}</p>}{record.payload.emailStatus === "NOT_CONFIGURED" && <p className="local-draft-note">The account is active locally. Email is not configured on the server yet.</p>}<div className="local-confirmation-connectivity"><ConnectivityStatus compact /></div>
      <div className="registration-confirmation-actions"><button className="button button-primary" type="button" disabled={makingPdf} onClick={() => void downloadPdf()}>{makingPdf ? <><LoaderCircle className="spin" size={14} /> Generating PDF…</> : <><Download size={14} /> Download local PDF</>}</button><button className="button button-light" type="button" onClick={() => window.print()}><Printer size={14} /> Print receipt</button>{hasReport && <Link className="button button-light" href="/?report=resume">Resume saved item report</Link>}</div>
    </section>
    {error && <p className="auth-error local-confirmation-error" role="alert">{error}</p>}
    <div className="registration-confirmation-pages">
    <article className="registration-paper"><header className="registration-paper-head"><span className="brand-mark"><Footprints size={16} /></span><div><b>foundly</b><small>REGISTRATION CONFIRMATION · PAGE 1 OF 2</small></div><ShieldCheck size={19} /></header><div className="registration-paper-body"><span className="section-kicker">LOCAL SUBMISSION RECEIVED</span><h2>Registration confirmation</h2><p className="registration-paper-lede">Dear {value(profile.name)}, Foundly confirms receipt of your profile details under the local reference below. {record.payload.localAccountActive ? "Your local demo account is active in this browser." : "Submit online when database access is available to activate your account."}</p><div className="registration-ref-box"><small>UNIQUE LOCAL REFERENCE</small><strong>{reference}</strong><span>Saved {formatISTDateTime(record.updatedAt) + " IST"}</span></div><div className="registration-detail-grid">
        <div><small>Full name</small><strong>{value(profile.name)}</strong></div><div><small>Email address</small><strong>{value(profile.email)}</strong></div><div><small>Mobile phone</small><strong>{phone}</strong></div><div><small>Account state</small><strong>{record.payload.localAccountActive ? "Active in this browser · local demo" : "Local draft · activation pending"}</strong></div><div className="registration-detail-wide"><small>Address</small><strong>{address || "Not provided"}</strong></div><div><small>Latitude</small><strong>{value(profile.latitude)}</strong></div><div><small>Longitude</small><strong>{value(profile.longitude)}</strong></div><div><small>Profile photo</small><strong>{record.payload.avatar ? "Included on page 2" : "Not provided"}</strong></div><div><small>Profile signature</small><strong>{record.payload.signatureUpload || record.payload.signatureDataUrl ? "Included on page 2" : "Not provided"}</strong></div>
      </div><div className="local-confirmation-caution"><ShieldCheck size={14} /><span>Passwords are never saved in the browser. Re-enter your password when submitting this registration to the connected database.</span></div></div><footer className="registration-paper-foot"><span>Local browser copy · keep this document secure</span><span>{reference}</span></footer></article>
      <article className="registration-paper registration-paper-second"><header className="registration-paper-head"><span className="brand-mark"><Footprints size={16} /></span><div><b>foundly</b><small>REGISTRATION CONFIRMATION · PAGE 2 OF 2</small></div><ShieldCheck size={19} /></header><div className="registration-paper-body"><span className="section-kicker">ENCLOSURE · PROFILE MEDIA</span><h2>Photograph &amp; signature</h2><p className="registration-paper-lede">The signature below is extracted as black ink from the submitted image. It is a profile mark and is not identity or signature verification.</p><div className="registration-media-grid"><section><small>PROFILE PHOTOGRAPH</small><LocalPreview image={record.payload.avatar} alt="Saved local profile photo" /></section><section><small>SIGNATURE OF APPLICANT</small><LocalSignaturePreview image={record.payload.signatureUpload} dataUrl={record.payload.signatureDataUrl} /></section></div><div className="registration-reference-footer"><small>LOCAL REGISTRATION REFERENCE</small><strong>{reference}</strong><p>{record.payload.localAccountActive ? "This local profile is active in the current browser and is not synchronized with a database." : "To activate this profile, complete registration online when the database is connected."}</p></div></div><footer className="registration-paper-foot"><span>Private profile copy · saved in this browser only</span><span>{reference}</span></footer></article>
    </div>
    <div className="local-confirmation-bottom"><button className="text-button" type="button" onClick={() => void clearLocalCopy()}>Delete local registration draft</button><Link className="button button-light" href={record.payload.localAccountActive ? "/dashboard" : "/admin/login"}>{record.payload.localAccountActive ? "Open member dashboard" : "Open admin dashboard"}</Link></div>
  </main>;
}
