import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Footprints, Mail } from "lucide-react";

type LegalPageProps = {
  eyebrow: string;
  title: string;
  summary: string;
  children: ReactNode;
};

const contactEmail = "upadhyayankur@gmail.com";

export function LegalPage({ eyebrow, title, summary, children }: LegalPageProps) {
  return (
    <div className="legal-site">
      <header className="legal-header">
        <div className="container legal-header-row">
          <Link className="brand" href="/" aria-label="Foundly home">
            <span className="brand-mark"><Footprints size={19} strokeWidth={2.1} /></span>
            foundly
          </Link>
          <nav className="legal-nav" aria-label="Information pages">
            <Link href="/about">About</Link>
            <Link href="/contact">Contact</Link>
            <Link href="/refund-policy">Refund policy</Link>
            <Link href="/privacy-policy">Privacy</Link>
          </nav>
        </div>
      </header>

      <main className="container legal-main">
        <Link className="legal-back" href="/"><ArrowLeft size={14} /> Back to Foundly</Link>
        <div className="legal-heading">
          <span className="section-kicker">{eyebrow}</span>
          <h1>{title}</h1>
          <p>{summary}</p>
          <span className="legal-updated">Last updated December 15, 2026</span>
        </div>

        <div className="legal-layout">
          <article className="legal-article">{children}</article>
          <aside className="legal-aside">
            <div className="legal-aside-card legal-contact-card">
              <span className="legal-aside-icon"><Mail size={17} /></span>
              <h2>Need help?</h2>
              <p>Questions about Foundly, a policy, or your information? Contact Ankur Upadhyay.</p>
              <a className="legal-email-link" href={`mailto:${contactEmail}`}>
                {contactEmail}<ArrowUpRight size={14} />
              </a>
            </div>
            <div className="legal-aside-card">
              <h2>More information</h2>
              <nav className="legal-aside-links" aria-label="More information">
                <Link href="/about">About Foundly</Link>
                <Link href="/contact">Contact</Link>
                <Link href="/refund-policy">Refund policy</Link>
                <Link href="/privacy-policy">Privacy policy</Link>
              </nav>
            </div>
          </aside>
        </div>
      </main>

      <footer className="site-footer legal-footer">
        <div className="container footer-row">
          <Link className="brand" href="/" aria-label="Foundly home">
            <span className="brand-mark"><Footprints size={17} strokeWidth={2.1} /></span>
            foundly
          </Link>
          <span>Made for the things that matter to you.</span>
          <div className="footer-links">
            <Link href="/about">About</Link>
            <Link href="/contact">Contact</Link>
            <Link href="/refund-policy">Refunds</Link>
            <Link href="/privacy-policy">Privacy</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
