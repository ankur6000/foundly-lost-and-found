"use client";

import { FormEvent, PointerEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, CircleCheck, Eye, EyeOff, Footprints, ImagePlus, LoaderCircle, LockKeyhole, Mail, MapPin, PenLine, ShieldCheck, Trash2, Upload, UserRound, X } from "lucide-react";
import { PhoneCountryPicker } from "@/components/phone-country-picker";
import { PHONE_COUNTRIES } from "@/lib/phone-countries";
import { getISTYearMonth } from "@/lib/time-format";
import { ConnectivityStatus } from "@/components/connectivity-status";
import { postalLookupMessage, usePostalCodeLookup } from "@/components/use-postal-code-lookup";

type Props = { mode: "login" | "register"; adminMode?: boolean };
type SignupOtpDialog = { attemptId: string; referenceNumber: string; maskedEmail: string; expiresAtMs: number; resendAtMs: number };
type RegistrationAddress = { addressLine1: string; addressLine2: string; city: string; region: string; postalCode: string; country: string };

export function AuthForm({ mode, adminMode = false }: Props) {
  const router = useRouter();
  const [formMode, setFormMode] = useState<"login" | "register">(mode);
  const isRegister = formMode === "register";
  const formRef = useRef<HTMLFormElement>(null);
  const pendingRegistrationRef = useRef<FormData | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const [signatureMode, setSignatureMode] = useState<"draw" | "upload">("draw");
  const [signatureFile, setSignatureFile] = useState<File | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [coordinates, setCoordinates] = useState<{ latitude: string; longitude: string; accuracy: number | null }>({ latitude: "", longitude: "", accuracy: null });
  const [locationMessage, setLocationMessage] = useState("");
  const [locationError, setLocationError] = useState(false);
  const [signatureConsent, setSignatureConsent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [passwordValue, setPasswordValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [googleProfile, setGoogleProfile] = useState<{ name: string; email: string } | null>(null);
  const [allowAddressLookup, setAllowAddressLookup] = useState(false);
  const [registrationPostalCode, setRegistrationPostalCode] = useState("");
  const [registrationCountry, setRegistrationCountry] = useState("");
  const [registrationAddress, setRegistrationAddress] = useState<RegistrationAddress>({ addressLine1: "", addressLine2: "", city: "", region: "", postalCode: "", country: "" });
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null);
  const [signupOtp, setSignupOtp] = useState<SignupOtpDialog | null>(null);
  const [signupOtpValue, setSignupOtpValue] = useState("");
  const [signupOtpFeedback, setSignupOtpFeedback] = useState("");
  const [signupOtpError, setSignupOtpError] = useState("");
  const [signupOtpBusy, setSignupOtpBusy] = useState(false);
  const [signupOtpSeconds, setSignupOtpSeconds] = useState(0);
  const [signupResendSeconds, setSignupResendSeconds] = useState(0);

  const postalLookupState = usePostalCodeLookup(isRegister ? registrationPostalCode : "", registrationCountry, (address) => {
    setRegistrationAddress((current) => ({ ...current, city: address.city || current.city, region: address.region || current.region, country: address.country || current.country }));
    if (address.country) setRegistrationCountry(address.country);
  });

  useEffect(() => {
    const currentUrl = new URL(window.location.href);
    const query = currentUrl.searchParams;
    if (query.get("google") === "1") {
      setFormMode("register");
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      // A Google redirect arrives as a navigation. A refresh should not refill
      // the previous Google identity into a fresh registration form.
      if (navigation?.type === "reload") {
        currentUrl.searchParams.delete("google");
        window.history.replaceState(window.history.state, "", `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
        setAuthNotice("Google signup was refreshed before completion. Continue with Google again to refill your verified details.");
      } else {
        void fetch("/api/auth/google/profile", { cache: "no-store" }).then(async (response) => {
          if (!response.ok) throw new Error("Google verification expired. Continue with Google again.");
          const profile = await response.json() as { name: string; email: string; verified: boolean };
          if (!profile.verified || !profile.name || !profile.email) throw new Error("Google could not confirm the profile. Continue with Google again.");
          setGoogleProfile({ name: profile.name, email: profile.email });
          currentUrl.searchParams.delete("google");
          window.history.replaceState(window.history.state, "", `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
        }).catch((caught) => {
          currentUrl.searchParams.delete("google");
          window.history.replaceState(window.history.state, "", `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
          setAuthNotice(caught instanceof Error ? caught.message : "Google verification expired.");
        });
      }
    }
    if (query.get("mode") === "register") setFormMode("register");
    const installHandler = (event: Event) => { event.preventDefault(); setInstallPrompt(event as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }); };
    window.addEventListener("beforeinstallprompt", installHandler);
    return () => window.removeEventListener("beforeinstallprompt", installHandler);
  }, [mode]);


  useEffect(() => {
    if (!googleProfile || !formRef.current) return;
    for (const [name, value] of [["name", googleProfile.name], ["email", googleProfile.email]]) {
      const field = formRef.current.elements.namedItem(name);
      if (field instanceof HTMLInputElement) field.value = value;
    }
  }, [googleProfile]);

  useEffect(() => {
    if (!signupOtp) return;
    const update = () => {
      const now = Date.now();
      setSignupOtpSeconds(Math.max(0, Math.ceil((signupOtp.expiresAtMs - now) / 1000)));
      setSignupResendSeconds(Math.max(0, Math.ceil((signupOtp.resendAtMs - now) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [signupOtp]);

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("error");
    const messages: Record<string, string> = {
      "google-not-configured": "Google sign-in is not configured yet. Use email and password, or add the Google OAuth credentials to the server environment.",
      "google-state": "Google sign-in could not verify this request. Please try again.",
      "google-failed": "Google sign-in did not complete. Please try again or use your email and password.",
      "google-cancelled": "Google sign-in was cancelled. Continue with Google again, or use your email and password.",
      "google-provider-unavailable": "Google sign-in could not connect to Google. Please try again; contact the administrator if the problem continues.",
      "google-oauth-rejected": "Google rejected the sign-in exchange. Check the OAuth client secret and the authorized redirect URI in Google Cloud.",
      "google-profile-unavailable": "Google did not return a verified profile. Please try again.",
      "database-unavailable": "Google verified your identity, but Foundly cannot reach MongoDB Atlas. Sign-in cannot finish until database access is restored.",
      "database-unavailable-signup": "Google verified your identity, but Foundly cannot reach MongoDB Atlas. Your name and email are filled in; account creation will work after database access is restored.",
      "database-unavailable-bad-credentials": "Google verified your identity, but MongoDB Atlas rejected the database credentials. Your name and email are filled in; correct the server's database URI and retry.",
      "database-unavailable-signup-bad-credentials": "Google verified your identity and your name and email are filled in. MongoDB Atlas rejected the server's database credentials; correct MONGODB_URI before creating the account.",
      "database-unavailable-schema": "Google verified your identity, but the Foundly database schema needs updating. Your name and email are filled in; update the database schema and retry.",
      "database-unavailable-signup-schema": "Google verified your identity and your name and email are filled in. Update the Foundly database schema before creating the account.",
      "database-unavailable-missing-config": "Google verified your identity, but MongoDB is not configured on the server. Your name and email are filled in; configure MONGODB_URI and restart Foundly.",
      "database-unavailable-signup-missing-config": "Google verified your identity and your name and email are filled in. Configure MONGODB_URI and restart Foundly before creating the account.",
      "database-unavailable-unavailable": "Google verified your identity, but Foundly cannot establish a MongoDB Atlas connection. Your name and email are filled in; restore database access and retry.",
      "database-unavailable-signup-unavailable": "Google verified your identity and your name and email are filled in. Restore the MongoDB Atlas connection before creating the account.",
      "database-unavailable-unknown": "Google verified your identity, but Foundly could not access MongoDB Atlas. Your name and email are filled in; review the server logs and database configuration.",
      "database-unavailable-signup-unknown": "Google verified your identity and your name and email are filled in. Check the Foundly database configuration before creating the account.",
      "database-unavailable-tls-handshake": "Google verified your account, but Foundly cannot sign you in until its secure connection to MongoDB Atlas is restored. Check Atlas Network Access and server firewall settings.",
      "database-unavailable-signup-tls-handshake": "Google verified your identity and your name and email are filled in. Account creation is waiting for Foundly's secure MongoDB Atlas connection to be restored.",
      "google-email-unverified": "Google did not confirm this email address. Choose a verified Google account, or create an account with email and verify it using the protected PDF code.",
      "account-restricted": "This account is restricted. Contact Foundly support for review.",
    };
    if (code && messages[code]) setAuthNotice(messages[code]);
  }, []);

  function destination(fallback: string) {
    const requested = new URLSearchParams(window.location.search).get("next");
    if (adminMode && (!requested?.startsWith("/admin") || requested.startsWith("//") || requested.includes("\\"))) return fallback;
    return requested?.startsWith("/") && !requested.startsWith("//") && !requested.includes("\\") ? requested : fallback;
  }

  function preserveDestination(event: React.MouseEvent<HTMLAnchorElement>) {
    const requested = new URLSearchParams(window.location.search).get("next");
    if (!requested?.startsWith("/") || requested.startsWith("//") || requested.includes("\\")) return;
    event.preventDefault();
    router.push(`${isRegister ? "/login" : "/register"}?next=${encodeURIComponent(requested)}`);
  }

  function handleAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 4 * 1024 * 1024) {
      setError("Choose an image under 4 MB for your profile photo.");
      event.target.value = "";
      return;
    }
    setError("");
    setAvatarUrl(URL.createObjectURL(file));
    setAvatarFile(file);
    
  }

  async function lookupAddress(latitude: string, longitude: string, accuracy?: number | null) {
    setLocationError(false);
    setLocationMessage("Coordinates captured. Looking up the address with Google Maps.");
    try {
      const query = new URLSearchParams({ lat: latitude, lon: longitude });
      if (typeof accuracy === "number" && Number.isFinite(accuracy)) query.set("accuracy", String(accuracy));
      const response = await fetch(`/api/geocode/reverse?${query.toString()}`, { cache: "no-store", signal: AbortSignal.timeout(12000) });
      const address = await response.json() as Record<string, string | boolean | undefined>;
      if (!response.ok) throw new Error(typeof address.error === "string" ? address.error : "Address lookup failed.");
      setRegistrationAddress((current) => ({
        ...current,
        addressLine1: typeof address.addressLine1 === "string" ? address.addressLine1 : "",
        city: typeof address.city === "string" ? address.city : "",
        region: typeof address.region === "string" ? address.region : "",
        postalCode: typeof address.postalCode === "string" ? address.postalCode : "",
        country: typeof address.country === "string" ? address.country : "",
      }));
      const accuracyText = typeof accuracy === "number" ? ` GPS accuracy is about ${Math.max(1, Math.round(accuracy))} m.` : "";
      const postcodeText = address.postalCodeVerified
        ? " The postal code was verified."
        : " The postal code could not be verified from this GPS fix; check it before saving.";
      if (typeof address.postalCode === "string") setRegistrationPostalCode(address.postalCode);
      if (typeof address.country === "string" && address.country) setRegistrationCountry(address.country);
      const displayName = typeof address.displayName === "string" && address.displayName ? address.displayName : "this location";
      setLocationMessage(`Google Maps found ${displayName}.${accuracyText}${postcodeText} Review the address before saving.`);
    } catch (caught) {
      setLocationError(true);
      setLocationMessage(caught instanceof Error ? caught.message : "Address lookup failed. Enter the address manually.");
    }
  }

  function locateMe(addressLookup = allowAddressLookup) {
    setLocationError(false);
    setLocationMessage("");
    if (!navigator.geolocation) {
      setLocationError(true);
      setLocationMessage("Location is unavailable here. You can enter your address below.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const latitude = String(coords.latitude);
        const longitude = String(coords.longitude);
        setCoordinates({ latitude, longitude, accuracy: coords.accuracy });
        
        if (!addressLookup) {
          setLocationMessage(`Coordinates captured (about ${Math.max(1, Math.round(coords.accuracy))} m accuracy). Address lookup is off; enter your address manually or allow map and address lookup.`);
          return;
        }
        void lookupAddress(latitude, longitude, coords.accuracy);
      },
      (positionError) => {
        setLocationError(true);
        const message = positionError.code === positionError.PERMISSION_DENIED
          ? "Location permission was denied. Allow location access in your browser settings, or enter your address manually."
          : positionError.code === positionError.TIMEOUT
            ? "The device could not get a GPS fix in time. Move near a window and try again, or enter your address manually."
            : "The device location is unavailable. Check that location services are enabled, or enter your address manually.";
        setLocationMessage(message);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  function canvasPoint(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const bounds = canvas.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * (canvas.width / bounds.width), y: (event.clientY - bounds.top) * (canvas.height / bounds.height) };
  }

  function startDrawing(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    drawingRef.current = true;
    canvas.setPointerCapture(event.pointerId);
    const point = canvasPoint(event);
    context.beginPath();
    context.moveTo(point.x, point.y);
  }

  function draw(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    const point = canvasPoint(event);
    context.lineWidth = 3;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#000000";
    context.lineTo(point.x, point.y);
    context.stroke();
  }

  function stopDrawing() { drawingRef.current = false;  }

  function clearSignature() {
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureFile(null);
    
  }

  async function finishRegistration(form: FormData) {
    const response = await fetch("/api/auth/register", { method: "POST", body: form });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Account creation failed.");
    pendingRegistrationRef.current = null;
    setSignupOtp(null);
    router.push(result.redirect ?? "/dashboard");
    router.refresh();
  }

  async function requestSignupOtp(form: FormData, resend = false) {
    const response = await fetch("/api/auth/register/email-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: form.get("email"), name: form.get("name"), phone: form.get("phone"), resend }),
    });
    const result = await response.json() as { ok?: boolean; error?: string; attemptId?: string; referenceNumber?: string; maskedEmail?: string; expiresInSeconds?: number; resendAfterSeconds?: number; alreadyVerified?: boolean; message?: string };
    if (!response.ok) throw new Error(result.error ?? "Email verification could not be started.");
    if (result.alreadyVerified && result.attemptId) {
      form.set("emailVerificationAttemptId", result.attemptId);
      await finishRegistration(form);
      return;
    }
    if (!result.attemptId) throw new Error("The verification request did not return a reference. Please try again.");
    pendingRegistrationRef.current = form;
    const now = Date.now();
    const expiresInSeconds = result.expiresInSeconds ?? 5 * 60;
    setSignupOtp({
      attemptId: result.attemptId,
      referenceNumber: result.referenceNumber ?? "",
      maskedEmail: result.maskedEmail ?? String(form.get("email") ?? "your email address"),
      expiresAtMs: now + expiresInSeconds * 1000,
      resendAtMs: now + (result.resendAfterSeconds ?? 30) * 1000,
    });
    setSignupOtpValue("");
    setSignupOtpError("");
    setSignupOtpFeedback(result.message ?? "Open the attached protected PDF to find your email verification code.");
  }

  function prepareRegistration(formElement: HTMLFormElement) {
    const form = new FormData(formElement);
    const localPhone = String(form.get("phone") ?? "").replace(/[^\d]/g, "");
    const selectedIso = String(form.get("phoneCountry") || "IN");
    const dialCode = PHONE_COUNTRIES.find((entry) => entry.iso === selectedIso)?.dialCode ?? "+91";
    const dialDigits = dialCode.replace(/\D/g, "");
    const nationalNumber = dialDigits && localPhone.startsWith(dialDigits) && localPhone.length > dialDigits.length + 6 ? localPhone.slice(dialDigits.length) : localPhone;
    form.set("phone", localPhone ? `+${dialDigits}${nationalNumber.replace(/^0+/, "")}` : "");
    form.set("latitude", coordinates.latitude);
    form.set("longitude", coordinates.longitude);
    if (signatureConsent && signatureMode === "draw" && canvasRef.current) {
      const dataUrl = canvasRef.current.toDataURL("image/png");
      const context = canvasRef.current.getContext("2d");
      const pixels = context?.getImageData(0, 0, canvasRef.current.width, canvasRef.current.height).data;
      const hasInk = pixels ? Array.from(pixels).some((channel, index) => index % 4 === 3 && channel > 0) : false;
      if (hasInk) form.set("signature", dataUrl);
      else form.delete("signature");
    }
    form.set("signatureConsent", signatureConsent ? "on" : "");
    form.set("consent", form.get("consent") === "on" ? "on" : "");
    if (avatarFile) form.set("avatar", avatarFile, avatarFile.name);
    if (signatureMode === "upload" && signatureFile) form.set("signatureFile", signatureFile, signatureFile.name);
    if (googleProfile) {
      form.set("name", googleProfile.name);
      form.set("email", googleProfile.email);
      form.set("googleSignup", "on");
      form.delete("password");
    }
    return form;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (isRegister) {
      if (!avatarFile) {
        setError("Add a profile photo to continue with registration.");
        return;
      }
      if (!signatureConsent) {
        setError("Confirm that you want to save the required profile signature.");
        return;
      }
      const canvas = canvasRef.current;
      const pixels = signatureMode === "draw" && canvas ? canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data : null;
      const hasDrawnSignature = Boolean(pixels && Array.from(pixels).some((channel, index) => index % 4 === 3 && channel > 0));
      if (signatureMode === "draw" ? !hasDrawnSignature : !signatureFile) {
        setError("Draw or upload your profile signature to continue.");
        return;
      }
    }
    setLoading(true);
    try {
      const form = new FormData(event.currentTarget);
      if (isRegister) {
        const registration = prepareRegistration(event.currentTarget);
        if (googleProfile) await finishRegistration(registration);
        else {
          pendingRegistrationRef.current = registration;
          await requestSignupOtp(registration);
        }
      } else {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: form.get("email"), password: form.get("password"), portal: adminMode ? "admin" : "member" }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Sign in failed.");
        router.push(destination(result.redirect ?? (adminMode ? "/admin" : "/dashboard")));
        router.refresh();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function verifySignupOtp() {
    const form = pendingRegistrationRef.current;
    if (!form || !signupOtp) return;
    setSignupOtpBusy(true);
    setSignupOtpError("");
    try {
      const response = await fetch("/api/auth/register/email-code/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), phone: form.get("phone"), attemptId: signupOtp.attemptId, code: signupOtpValue }),
      });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok) throw new Error(result.error ?? "The code could not be verified.");
      form.set("emailVerificationAttemptId", signupOtp.attemptId);
      setSignupOtpFeedback("Email verified. Finishing your Foundly account setup…");
      setLoading(true);
      await finishRegistration(form);
    } catch (caught) {
      setSignupOtpError(caught instanceof Error ? caught.message : "Verification failed. Check the code and try again.");
    } finally {
      setLoading(false);
      setSignupOtpBusy(false);
    }
  }

  async function resendSignupOtp() {
    const form = pendingRegistrationRef.current;
    if (!form || signupOtpBusy || signupResendSeconds > 0) return;
    setSignupOtpBusy(true);
    setSignupOtpError("");
    try {
      await requestSignupOtp(form, true);
    } catch (caught) {
      setSignupOtpError(caught instanceof Error ? caught.message : "A new verification PDF could not be sent.");
    } finally {
      setSignupOtpBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-top"><Link className="auth-back" href="/"><ArrowLeft size={15} /> Back to Foundly</Link><Link className="brand" href="/"><span className="brand-mark"><Footprints size={19} /></span>foundly</Link><span className="auth-top-caption">{adminMode ? "Administrator access" : isRegister ? "A little help goes a long way" : "Welcome back"}</span></div>
      <div className="auth-layout">
        <aside className="auth-aside">
          <div className="auth-aside-orb" />
          <div className="auth-aside-content">
            <span className="eyebrow"><i className="eyebrow-dot" /> {adminMode ? "FOUNDLY ADMIN CONSOLE" : "YOUR FOUNDLY SPACE"}</span>
            <h1>{adminMode ? <>A clearer view<br />of <em>every return.</em></> : isRegister ? <>Good things<br />start with <em>people.</em></> : <>Your search<br />is still <em>here.</em></>}</h1>
            <p>{adminMode ? "Sign in with an administrator account to review reports, claims, safety alerts, and community activity." : isRegister ? "Create a private profile to report an item, claim a possible match, and get approval and collection updates in one place." : "Sign in to review claims, follow pickup or courier updates, and download your collection receipts."}</p>
            <div className="auth-aside-list"><span><ShieldCheck size={15} /> Private details stay protected</span><span><Check size={15} /> Item holders review ownership claims</span><span><MapPin size={15} /> Pickup route based on reported map distance</span></div>
          </div>
          <div className="auth-aside-foot">One thoughtful community. More things finding their way home.</div>
        </aside>

        <section className="auth-card">
          <div className="auth-card-heading"><div className="auth-icon"><UserRound size={19} /></div><div><span className="section-kicker">{adminMode ? "ADMINISTRATOR SIGN IN" : isRegister ? "CREATE YOUR ACCOUNT" : "MEMBER SIGN IN"}</span><h2>{adminMode ? "Admin sign in" : isRegister ? "Join your community" : "Welcome back"}</h2><p>{adminMode ? "Use your assigned administrator email and password." : isRegister ? "Set up your profile in a couple of minutes." : "Pick up right where you left off."}</p></div></div>

          <form className="auth-form" ref={formRef} onSubmit={submit}>
            {isRegister && <ConnectivityStatus compact />}
            {isRegister && googleProfile && <div className="google-profile-confirmed"><CircleCheck size={15} className="verified-check" /><span>Google verified. Your name and email were filled from your Google account and are locked.</span></div>}
            {!adminMode && <a className="google-auth-button" href={`/api/auth/google?flow=${isRegister ? "register" : "login"}`}>
              <svg className="google-mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-2 4.6-4.2 6l6.8 5.3c4-3.7 6-9 6-15Z" />
                <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.8-5.3c-1.8 1.2-4 1.9-6.7 1.9-5.1 0-9.4-3.4-11-8l-7 5.4C9.3 39.6 16.1 44 24 44Z" />
                <path fill="#FBBC05" d="M13 27.8a12 12 0 0 1 0-7.6l-7-5.4a20 20 0 0 0 0 18.4l7-5.4Z" />
                <path fill="#EA4335" d="M24 12.2c3 0 5.7 1 7.8 3.1l5.9-5.9C34.1 6 29.5 4 24 4 16.1 4 9.3 8.4 6 14.8l7 5.4c1.6-4.6 5.9-8 11-8Z" />
              </svg>
              Continue with Google
            </a>}
            {isRegister && <div className="profile-photo-field">
              <label className="avatar-uploader" htmlFor="profile-avatar">
                {avatarUrl ? <img src={avatarUrl} alt="Selected profile preview" /> : <span><ImagePlus size={20} /></span>}
                <i><Upload size={13} /></i>
              </label>
              <div><label className="auth-label" htmlFor="profile-avatar">Profile photo <small>Required</small></label><p>JPG, PNG or WebP · up to 4 MB</p><input id="profile-avatar" className="file-input" type="file" name="avatar" accept="image/jpeg,image/png,image/webp" required onChange={handleAvatar} /></div>
            </div>}

            {isRegister && <div className="auth-grid">
              <div className="auth-field"><label htmlFor="name">Full name <small>Required</small> {googleProfile && isRegister && <small className="verified-inline"><CircleCheck size={13} className="verified-check" /> Google verified</small>}</label><input id="name" name="name" autoComplete="name" required minLength={2} maxLength={100} placeholder="Your name" readOnly={isRegister && !!googleProfile} className={isRegister && googleProfile ? "verified-locked-field" : undefined} /></div>
              <div className="auth-field"><label htmlFor="phone">Mobile phone <small>Required</small></label><div className="phone-entry"><PhoneCountryPicker /><input id="phone" name="phone" type="tel" autoComplete="tel-national" required maxLength={24} placeholder="Mobile number" /></div></div>
            </div>}

            <div className="auth-field"><label htmlFor="email">{adminMode ? "Administrator email" : "Email address"} {isRegister && <small>Required</small>} {googleProfile && isRegister && <small className="verified-inline"><CircleCheck size={13} className="verified-check" /> Verified</small>}</label><input id="email" name="email" type="email" autoComplete="email" required maxLength={254} placeholder="you@example.com" readOnly={isRegister && !!googleProfile} className={isRegister && googleProfile ? "verified-locked-field" : undefined} /></div>
            {(!isRegister || !googleProfile) && <div className="auth-field"><label htmlFor="password">Password {isRegister && <small>Required · at least 10 characters</small>}</label><div className="password-wrap"><input id="password" name="password" type={showPassword ? "text" : "password"} value={passwordValue} onChange={(event) => setPasswordValue(event.target.value)} autoComplete={isRegister ? "new-password" : "current-password"} minLength={isRegister ? 10 : undefined} required maxLength={128} placeholder={isRegister ? "Create a strong password" : "Enter your password"} /><button className="password-toggle" type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>{isRegister && <div className={`password-strength strength-${[passwordValue.length >= 10, /[a-z]/.test(passwordValue) && /[A-Z]/.test(passwordValue), /\d/.test(passwordValue), /[^A-Za-z0-9]/.test(passwordValue)].filter(Boolean).length}`} aria-live="polite"><span>{[passwordValue.length >= 10, /[a-z]/.test(passwordValue) && /[A-Z]/.test(passwordValue), /\d/.test(passwordValue), /[^A-Za-z0-9]/.test(passwordValue)].filter(Boolean).length < 2 ? "Weak" : [passwordValue.length >= 10, /[a-z]/.test(passwordValue) && /[A-Z]/.test(passwordValue), /\d/.test(passwordValue), /[^A-Za-z0-9]/.test(passwordValue)].filter(Boolean).length < 4 ? "Good" : "Strong"}</span><i /><i /><i /><i /></div>}</div>}

            {isRegister && <>
              <div className="auth-section-label"><span>YOUR PRIVATE DETAILS</span><small>Only visible to you and authorized admins</small></div>
              <div className="auth-field"><label htmlFor="addressLine1">Street address <small>Required</small></label><input id="addressLine1" name="addressLine1" autoComplete="address-line1" required maxLength={160} placeholder="House number and street" value={registrationAddress.addressLine1} onChange={(event) => setRegistrationAddress((current) => ({ ...current, addressLine1: event.target.value }))} /></div>
              <div className="auth-field"><label htmlFor="addressLine2">Apartment or unit <small>Required · enter N/A if not applicable</small></label><input id="addressLine2" name="addressLine2" autoComplete="address-line2" required maxLength={160} placeholder="Apartment, suite, unit, or N/A" value={registrationAddress.addressLine2} onChange={(event) => setRegistrationAddress((current) => ({ ...current, addressLine2: event.target.value }))} /></div>
              <div className="auth-grid three-cols registration-postal-grid">
                <div className="auth-field"><label htmlFor="city">City <small>Required</small></label><input id="city" name="city" autoComplete="address-level2" required maxLength={100} placeholder="City" value={registrationAddress.city} onChange={(event) => setRegistrationAddress((current) => ({ ...current, city: event.target.value }))} /></div>
                <div className="auth-field"><label htmlFor="region">State / region <small>Required</small></label><input id="region" name="region" autoComplete="address-level1" required maxLength={100} placeholder="Region" value={registrationAddress.region} onChange={(event) => setRegistrationAddress((current) => ({ ...current, region: event.target.value }))} /></div>
                <div className="auth-field"><label htmlFor="postalCode">Postal code <small>Required</small></label><input id="postalCode" name="postalCode" autoComplete="postal-code" required maxLength={24} placeholder="Code" value={registrationAddress.postalCode} onChange={(event) => { setRegistrationAddress((current) => ({ ...current, postalCode: event.target.value })); setRegistrationPostalCode(event.target.value); }} />{postalLookupMessage(postalLookupState) && <small className={`postal-lookup-note ${postalLookupState}`}>{postalLookupMessage(postalLookupState)}</small>}</div>
              </div>
              <div className="auth-field"><label htmlFor="country">Country <small>Required</small></label><input id="country" name="country" autoComplete="country-name" required maxLength={100} placeholder="Country" value={registrationAddress.country} onChange={(event) => { setRegistrationAddress((current) => ({ ...current, country: event.target.value })); setRegistrationCountry(event.target.value); }} /></div>

              <label className="consent-row geocode-consent"><input type="checkbox" checked={allowAddressLookup} onChange={(event) => { const checked = event.target.checked; setAllowAddressLookup(checked); if (checked) { if (coordinates.latitude) void lookupAddress(coordinates.latitude, coordinates.longitude, coordinates.accuracy); else locateMe(true); } }} /><span>Allow Foundly to use my current location to fill my address and show its map. If I allow location access, Foundly looks up the address automatically; I can still edit it.</span></label>
              <div className="location-control"><div><strong><MapPin size={14} /> Current location</strong><span>{coordinates.latitude ? `${Number(coordinates.latitude).toFixed(5)}, ${Number(coordinates.longitude).toFixed(5)}${coordinates.accuracy !== null ? ` - GPS accuracy about ${Math.max(1, Math.round(coordinates.accuracy))} m` : ""}` : "Optional; choose when to share"}</span></div><button type="button" onClick={() => { setAllowAddressLookup(true); locateMe(true); }}><MapPin size={13} /> Use my location &amp; fill address</button></div>
              {locationMessage && <p className={`location-message ${locationError ? "location-error" : ""}`} role="status">{locationMessage}</p>}
              {coordinates.latitude && !allowAddressLookup && <p className="location-message">Coordinates are saved privately. Allow map sharing above to display the map and look up the address.</p>}
              {coordinates.latitude && allowAddressLookup && <div className="registration-map"><iframe title="Selected current location in Google Maps" loading="lazy" referrerPolicy="no-referrer-when-downgrade" src={`https://maps.google.com/maps?q=${encodeURIComponent(`${coordinates.latitude},${coordinates.longitude}`)}&z=17&output=embed`} /><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${coordinates.latitude},${coordinates.longitude}`)}`} target="_blank" rel="noreferrer">Open this pin in Google Maps</a></div>}
              
              <input type="hidden" name="latitude" value={coordinates.latitude} /><input type="hidden" name="longitude" value={coordinates.longitude} />

              <div className="auth-section-label signature-title"><span>PROFILE SIGNATURE</span><small>Required · protected after upload</small></div>
              <div className="signature-tabs"><button type="button" className={signatureMode === "draw" ? "active" : ""} onClick={() => setSignatureMode("draw")}><PenLine size={13} /> Draw signature</button><button type="button" className={signatureMode === "upload" ? "active" : ""} onClick={() => setSignatureMode("upload")}><Upload size={13} /> Upload image</button></div>
              {signatureMode === "draw" ? <div className="signature-pad-wrap"><canvas ref={canvasRef} className="signature-pad" width={720} height={180} onPointerDown={startDrawing} onPointerMove={draw} onPointerUp={stopDrawing} onPointerCancel={stopDrawing} aria-label="Draw your required profile signature" /><span>Draw with your finger or mouse</span><button className="clear-signature" type="button" onClick={clearSignature} aria-label="Clear signature"><Trash2 size={13} /> Clear</button></div> : <label className="signature-upload"><Upload size={17} /><span>{signatureFile?.name ?? "Choose a PNG or JPEG signature image"}<small>Up to 1 MB · required</small></span><input type="file" name="signatureFile" accept="image/png,image/jpeg" required onChange={(event) => { setSignatureFile(event.target.files?.[0] ?? null);  }} /></label>}
              <label className="consent-row signature-consent-row"><input type="checkbox" checked={signatureConsent} required onChange={(event) => setSignatureConsent(event.target.checked)} /><span>I consent to store my required profile signature. It is a personal profile mark, not identity or legal-signature verification.</span></label>

              <label className="consent-row required-consent"><input type="checkbox" name="consent" required /><span>I agree to save the profile details I provided to Foundly account storage. My phone, address, coordinates, photo, and signature are private profile data; my exact location is not shown on public listings.</span></label>
            </>}

            {!isRegister && <div className="auth-forgot-row"><Link href="/forgot-password">Forgot your password?</Link></div>}


            {error && <p className="auth-error" role="alert">{error}</p>}
            {authNotice && <p className="auth-error" role="status">{authNotice}</p>}
            <button className="button button-primary auth-submit" disabled={loading}>{loading ? <><LoaderCircle className="spin" size={15} /> {isRegister ? googleProfile ? "Creating your account…" : "Sending verification PDF…" : "Signing in…"}</> : <>{isRegister ? googleProfile ? "Create my account" : "Verify email & continue" : "Sign in"} <ArrowRight size={15} /></>}</button>
          </form>
          {isRegister && signupOtp && <div className="member-otp-backdrop" role="presentation">
            <section className="member-otp-dialog" role="dialog" aria-modal="true" aria-labelledby="signup-otp-title">
              <div className="member-otp-icon"><LockKeyhole size={21} /></div>
              <button type="button" className="member-otp-close" aria-label="Close verification" onClick={() => setSignupOtp(null)}><X size={18} /></button>
              <p className="section-kicker">SECURE EMAIL VERIFICATION</p>
              <h3 id="signup-otp-title">Verify your email</h3>
              <p>We sent a six-digit code to <strong>{signupOtp.maskedEmail}</strong>. Open the attached PDF using the last 10 digits of the mobile number entered during signup.</p>
              <label className="member-otp-label" htmlFor="signup-email-code">Email verification code</label>
              <input id="signup-email-code" className="member-otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={signupOtpValue} onChange={(event) => setSignupOtpValue(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••••" autoFocus />
              <div className="member-otp-meta"><span>{signupOtpSeconds > 0 ? `Code expires in ${Math.floor(signupOtpSeconds / 60)}:${String(signupOtpSeconds % 60).padStart(2, "0")}` : "Code expired. Request a new PDF."}</span><button type="button" className="member-otp-resend" disabled={signupOtpBusy || signupResendSeconds > 0} onClick={() => void resendSignupOtp()}>{signupOtpBusy ? "Sending…" : signupResendSeconds > 0 ? `Resend in ${signupResendSeconds}s` : "Resend PDF"}</button></div>
              {signupOtp.referenceNumber && <p className="signup-otp-reference">Tracking reference <strong>SR {signupOtp.referenceNumber}</strong></p>}
              {signupOtpFeedback && <p className="member-otp-feedback"><Mail size={14} /> {signupOtpFeedback}</p>}
              {signupOtpError && <p className="member-otp-feedback error" role="alert">{signupOtpError}</p>}
              <div className="member-otp-actions"><button type="button" className="button button-light" disabled={signupOtpBusy} onClick={() => setSignupOtp(null)}>Cancel</button><button type="button" className="button button-primary" disabled={signupOtpBusy || signupOtpValue.length !== 6 || signupOtpSeconds === 0} onClick={() => void verifySignupOtp()}>{signupOtpBusy || loading ? <><LoaderCircle className="spin" size={15} /> Verifying…</> : <>Verify &amp; create account <ArrowRight size={15} /></>}</button></div>
            </section>
          </div>}
          {!adminMode && <p className="auth-switch">{isRegister ? "Already have an account?" : "New to Foundly?"} <button type="button" className="auth-mode-toggle" onClick={() => { setFormMode(isRegister ? "login" : "register"); setError(""); setAuthNotice(""); }}>{isRegister ? "Sign in" : "Create your account"}</button></p>}
          {!isRegister && !adminMode && <p className="auth-switch admin-login-link"><Link href="/admin/login">Administrator sign in</Link></p>}
          {adminMode && <p className="auth-switch admin-login-link"><Link href="/account">Return to member sign in</Link></p>}
          {installPrompt && <button type="button" className="button button-light auth-install-button" onClick={() => void installApp()}>Add Foundly to this device</button>}
          <p className="auth-safe-note"><ShieldCheck size={13} /> Passwords are securely hashed before database storage. Profile media is encrypted before it reaches the database.</p>
        </section>
      </div>
      <div className="auth-footer">© {getISTYearMonth(new Date()).year} Foundly <span>·</span> Made for things that matter<nav aria-label="Legal and support"><Link href="/privacy-policy">Privacy policy</Link><Link href="/contact">Contact</Link></nav></div>
    </main>
  );
}



