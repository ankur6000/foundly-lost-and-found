"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, Printer } from "lucide-react";

export function RegistrationConfirmationActions() {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const automaticDownloadStarted = useRef(false);

  const downloadPdf = useCallback(async () => {
    setDownloading(true); setError("");
    try {
      const response = await fetch("/api/profile/registration-confirmation", { cache: "no-store" });
      if (!response.ok) { const result = await response.json().catch(() => null); throw new Error(result?.error || "The registration PDF could not be generated."); }
      if (!response.headers.get("content-type")?.includes("application/pdf")) throw new Error("The server did not return a PDF file.");
      const blob = await response.blob(); const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = `foundly-registration-${new Date().toISOString().slice(0, 10)}.pdf`; link.style.display = "none";
      document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The registration PDF could not be downloaded."); }
    finally { setDownloading(false); }
  }, []);

  useEffect(() => {
    if (automaticDownloadStarted.current) return;
    automaticDownloadStarted.current = true;
    void downloadPdf();
  }, [downloadPdf]);

  return <div className="registration-confirmation-actions">
    <button className="button button-light" type="button" onClick={() => window.print()}><Printer size={15} /> Print confirmation</button>
    <button className="button button-primary" type="button" onClick={() => void downloadPdf()} disabled={downloading}>{downloading ? <LoaderCircle className="spin" size={14} /> : <Download size={15} />}{downloading ? " Preparing PDF…" : " Download 2-page PDF"}</button>
    {error && <p className="registration-download-error" role="alert">{error}</p>}
  </div>;
}

