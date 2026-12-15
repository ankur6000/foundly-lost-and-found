"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Footprints, LoaderCircle, Mail, ShieldCheck } from "lucide-react";

type ApiResult = { message?: string; error?: string };

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data = await response.json() as ApiResult;
      if (!response.ok) throw new Error(data.message || data.error || "Password recovery is unavailable. Try again later.");
      setMessage(data.message || "If that email has an account, a reset link will be sent.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Password recovery is unavailable. Try again later.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="reset-page"><div className="reset-card">
    <Link className="brand" href="/"><span className="brand-mark"><Footprints size={19} /></span>foundly</Link>
    <div className="auth-icon"><Mail size={19} /></div>
    <span className="section-kicker">ACCOUNT RECOVERY</span>
    <h1>Reset your password</h1>
    <p>Enter your account email. If it exists, we will send a one-time reset link.</p>
    <form className="auth-form" onSubmit={submit}>
      <div className="auth-field"><label htmlFor="recovery-email">Email address</label><input id="recovery-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></div>
      <button className="button button-primary auth-submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={14} /> Sending…</> : <>Send reset link <ArrowRight size={14} /></>}</button>
    </form>
    {message && <p className="reset-feedback" role="status">{message}</p>}
    <Link className="auth-switch" href="/login">Back to sign in</Link>
    <small><ShieldCheck size={12} /> Reset links expire after one hour and can be used once.</small>
  </div></main>;
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (password !== confirm) { setMessage("Passwords do not match."); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await response.json() as ApiResult;
      if (!response.ok) throw new Error(data.error || "Password reset failed.");
      setDone(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Password reset failed.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="reset-page"><div className="reset-card">
    <Link className="brand" href="/"><span className="brand-mark"><Footprints size={19} /></span>foundly</Link>
    <div className="auth-icon">{done ? <Check size={19} /> : <ShieldCheck size={19} />}</div>
    <span className="section-kicker">ACCOUNT RECOVERY</span>
    <h1>{done ? "Password updated" : "Choose a new password"}</h1>
    <p>{done ? "Your other active sessions have been signed out. Sign in with your new password." : "Use at least 10 characters, including a letter and a number."}</p>
    {done ? <Link className="button button-primary auth-submit" href="/login">Continue to sign in <ArrowRight size={14} /></Link> : <form className="auth-form" onSubmit={submit}>
      <div className="auth-field"><label htmlFor="new-password">New password</label><input id="new-password" type="password" required minLength={10} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /></div>
      <div className="auth-field"><label htmlFor="confirm-password">Confirm password</label><input id="confirm-password" type="password" required minLength={10} maxLength={128} value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" /></div>
      {message && <p className="auth-error" role="alert">{message}</p>}
      <button className="button button-primary auth-submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={14} /> Saving…</> : <>Update password <ArrowRight size={14} /></>}</button>
    </form>}
  </div></main>;
}
