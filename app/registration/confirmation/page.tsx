import { redirect } from "next/navigation";
import { Check, Footprints, ShieldCheck } from "lucide-react";
import { RegistrationConfirmationActions } from "@/components/registration-confirmation-actions";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Registration confirmation · Foundly" };

function value(value: string | null | undefined) { return value?.trim() || "Not provided"; }

export default async function RegistrationConfirmationPage({ searchParams }: { searchParams: Promise<{ ref?: string; mail?: string }> }) {
  const authUser = await getAuthUser();
  if (!authUser) redirect("/account");
  const { ref, mail } = await searchParams;
  if (ref && ref !== authUser.id) redirect("/dashboard");
  const profile = await prisma.user.findUnique({
    where: { id: authUser.id },
    select: { id: true, name: true, email: true, phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true, latitude: true, longitude: true, profilePhotoMime: true, signatureMime: true, profileConsentAt: true, emailVerifiedAt: true, createdAt: true },
  });
  if (!profile) redirect("/account");
  const address = [profile.addressLine1, profile.addressLine2, profile.city, profile.region, profile.postalCode, profile.country].filter(Boolean).join(", ");
  const registrationRef = `FDY-${profile.id.toUpperCase()}`;

  return <main className="registration-confirmation-page">
    <header className="registration-confirmation-top"><a className="brand" href="/"><span className="brand-mark"><Footprints size={19} /></span>foundly</a><a href="/dashboard">Go to dashboard →</a></header>
    <section className="registration-confirmation-intro"><span><Check size={17} /></span><p className="section-kicker">ACCOUNT CREATED</p><h1>Your Foundly profile is ready.</h1><p>{mail === "sent" ? "Your private two-page registration PDF was also sent to your registered email address." : "Your registration PDF is ready below. Email delivery is pending configuration or could not be completed."} If this browser blocks the download, use the button below.</p><RegistrationConfirmationActions /></section>
    <div className="registration-confirmation-pages">
      <article className="registration-paper">
        <header className="registration-paper-head"><span className="brand-mark"><Footprints size={16} /></span><div><b>foundly</b><small>ACCOUNT REGISTRATION RECORD · PAGE 1 OF 2</small></div><ShieldCheck size={19} /></header>
        <div className="registration-paper-body"><span className="section-kicker">REGISTRATION CONFIRMED</span><h2>Member profile</h2><p className="registration-paper-lede">Your account has been created. This private record summarizes the information supplied during registration.</p>
          <div className="registration-ref-box"><small>UNIQUE REGISTRATION REFERENCE</small><strong>{registrationRef}</strong><span>Created {profile.createdAt.toLocaleString("en", { dateStyle: "long", timeStyle: "short" })}</span></div>
          <div className="registration-detail-grid">
            <div><small>Full name</small><strong>{value(profile.name)}</strong></div><div><small>Email address</small><strong>{profile.email}</strong></div>
            <div><small>Mobile phone</small><strong>{value(profile.phone)}</strong></div><div><small>Email verification</small><strong>{profile.emailVerifiedAt ? "Verified" : "Not verified"}</strong></div>
            <div className="registration-detail-wide"><small>Address</small><strong>{address || "Not provided"}</strong></div>
            <div><small>Latitude</small><strong>{profile.latitude ?? "Not provided"}</strong></div><div><small>Longitude</small><strong>{profile.longitude ?? "Not provided"}</strong></div>
            <div><small>Profile photo</small><strong>{profile.profilePhotoMime ? "Included on page 2" : "Not provided"}</strong></div><div><small>Profile signature</small><strong>{profile.signatureMime ? "Included on page 2" : "Not provided"}</strong></div>
          </div>
        </div>
        <footer className="registration-paper-foot"><span>Private account information · Keep this document secure</span><span>Reference {registrationRef}</span></footer>
      </article>
      <article className="registration-paper registration-paper-second">
        <header className="registration-paper-head"><span className="brand-mark"><Footprints size={16} /></span><div><b>foundly</b><small>ACCOUNT REGISTRATION RECORD · PAGE 2 OF 2</small></div><ShieldCheck size={19} /></header>
        <div className="registration-paper-body"><span className="section-kicker">PROFILE MEDIA</span><h2>Photo &amp; signature</h2><p className="registration-paper-lede">These private images are available only to you and authorized Foundly administrators.</p>
          <div className="registration-media-grid">
            <section><small>PROFILE PHOTO</small>{profile.profilePhotoMime ? <img src="/api/profile/media/avatar" alt="Your private profile photo" /> : <div className="registration-media-placeholder">No profile photo was supplied</div>}</section>
            <section><small>PROFILE SIGNATURE</small>{profile.signatureMime ? <img className="registration-signature-image signature-ink-reveal" src="/api/profile/media/signature" alt="Your saved profile signature" /> : <div className="registration-media-placeholder">No profile signature was supplied</div>}</section>
          </div>
          <div className="registration-reference-footer"><small>REGISTRATION REFERENCE</small><strong>{registrationRef}</strong><p>These images reproduce the media stored on your profile when the account was created.</p></div>
        </div>
        <footer className="registration-paper-foot"><span>Profile media encrypted before storage</span><span>Reference {registrationRef}</span></footer>
      </article>
    </div>
  </main>;
}
