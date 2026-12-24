"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownRight,
  ArrowRight,
  Award,
  Backpack,
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  Footprints,
  Headphones,
  Heart,
  Laptop,
  LockKeyhole,
  MapPin,
  Menu,
  PackageCheck,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Watch,
  X,
} from "lucide-react";
import { SmartUploadModal, type ReportType } from "@/components/smart-upload-modal";
import { formatISTDateTime, getISTYearMonth } from "@/lib/time-format";

type FeedFilter = "ALL" | "LOST" | "FOUND";
type FeedItem = {
  id: string;
  title: string;
  place: string;
  when: string;
  type: Exclude<FeedFilter, "ALL">;
  status: "Searching" | "AI matched" | "Claim pending" | "Claimed" | "Returned";
  art: string;
  icon: typeof Watch;
};

type LiveFeedItem = { id: string; title: string; type: "LOST" | "FOUND"; status: string; hasApprovedClaim?: boolean; category: string; locationLabel: string | null; createdAt: string; publicImageMime: string | null };

function displayDate(value: string) {
  return `${formatISTDateTime(value, { dateStyle: "medium", timeStyle: "short" })} IST`;
}

function appear(delay = 0) {
  return {
    initial: { opacity: 0, y: 18 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, amount: 0.16 },
    transition: { duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] },
  } as const;
}

function Brand() {
  return (
    <a className="brand" href="#home" aria-label="Foundly home">
      <span className="brand-mark"><Footprints size={19} strokeWidth={2.1} /></span>
      foundly
    </a>
  );
}

function HeroArtwork() {
  return (
    <motion.div className="hero-visual" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.8, delay: 0.15 }} aria-label="Illustration of two lost items being matched">
      <div className="hero-glow" />
      <div className="visual-orb"><i className="orbit-dot one" /><i className="orbit-dot two" /></div>
      <motion.div className="match-core" animate={{ y: [0, -5, 0], rotate: [-7, -4, -7] }} transition={{ repeat: Infinity, duration: 5, ease: "easeInOut" }}>
        <div className="match-core-inner"><Sparkles size={31} strokeWidth={1.7} /></div>
      </motion.div>
      <motion.div className="floating-card float-card-top" initial={{ opacity: 0, x: -18 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.55, duration: 0.55 }}>
        <div className="mini-art lilac"><Watch size={21} /></div>
        <div><strong>Item photo</strong><small>Private visual scan</small></div>
      </motion.div>
      <motion.div className="floating-card float-card-bottom" initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.72, duration: 0.55 }}>
        <div className="mini-art mint"><Heart size={21} /></div>
        <div><strong>Match review</strong><small>Ownership stays protected</small></div>
      </motion.div>
      <motion.div className="match-pill" animate={{ scale: [1, 1.04, 1] }} transition={{ repeat: Infinity, duration: 3.5 }}><Check size={12} /> Review before sharing</motion.div>
      <div className="location-chip"><MapPin size={12} /> Private location</div>
    </motion.div>
  );
}

function StatusTag({ status }: { status: FeedItem["status"] }) {
  const className = status === "AI matched" ? "matched" : status === "Returned" ? "returned" : status === "Claimed" ? "claimed" : status === "Claim pending" ? "claim-pending" : "";
  return <span className={`status-tag ${className}`}><i className="tiny-dot" />{status}</span>;
}

function FeedCard({ item, index }: { item: FeedItem; index: number }) {
  const Icon = item.icon;
  return (
    <motion.article className="item-card" layout {...appear(index * 0.05)}>
      <div className={`item-art ${item.art}`}>
        <StatusTag status={item.status} />
        <div className="item-symbol"><Icon size={32} strokeWidth={1.55} /></div>
      </div>
      <div className="item-body">
        <h3>{item.title}</h3>
        <div className="item-meta"><MapPin size={12} />{item.place}</div>
        <div className="item-foot"><span className="item-type">{item.type === "LOST" ? "Lost item" : "Found item"}</span><span>{item.when}</span></div>
      </div>
    </motion.article>
  );
}

export function LandingPage() {
  const router = useRouter();
  const [modalType, setModalType] = useState<ReportType | null>(null);
  const [filter, setFilter] = useState<FeedFilter>("ALL");
  const [feedItems, setFeedItems] = useState<FeedItem[]>([]);
  const [feedUnavailable, setFeedUnavailable] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const feedHasLoaded = useRef(false);
  const visibleItems = feedItems.filter((item) => filter === "ALL" || item.type === filter);

  useEffect(() => {
    const controller = new AbortController();
    async function refreshFeed() {
      try {
        const response = await fetch("/api/community/feed", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("feed unavailable");
        const result = await response.json() as { items?: LiveFeedItem[] };
        const art = ["amber", "mint", "blue", "pink", "lilac", "sand"];
        setFeedItems((result.items ?? []).map((item, index) => ({
          id: item.id,
          title: item.title,
          place: item.locationLabel || item.category || "Location not shared",
          when: displayDate(item.createdAt),
          type: item.type,
          status: item.status === "RETURNED" ? "Returned" : item.status === "CLAIMED" || item.hasApprovedClaim ? "Claimed" : item.status === "CLAIM_PENDING" ? "Claim pending" : item.status === "AI_MATCHED" ? "AI matched" : "Searching",
          art: art[index % art.length],
          icon: item.type === "LOST" ? Backpack : item.publicImageMime ? Camera : PackageCheck,
        })));
        feedHasLoaded.current = true;
        setFeedUnavailable(false);
      } catch {
        if (!controller.signal.aborted && !feedHasLoaded.current) setFeedUnavailable(true);
      }
    }
    void refreshFeed();
    const timer = window.setInterval(() => void refreshFeed(), 30_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    const report = new URLSearchParams(window.location.search).get("report");
    if (report === "resume") {
      router.push(`/login?next=${encodeURIComponent("/?report=lost")}`);
      return;
    }
    if (report !== "lost" && report !== "found") return;
    void fetch("/api/auth/me", { cache: "no-store" }).then((response) => {
      if (response.ok) {
        setModalType(report === "lost" ? "LOST" : "FOUND");
        window.history.replaceState(null, "", "/");
      } else {
        // Preserve the requested report so it can open after sign-in.
        router.push(`/login?next=${encodeURIComponent(`/?report=${report}`)}`);
      }
    }).catch(() => router.push("/login"));
  }, [router]);

  async function startReport(type: ReportType) {
    const response = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
    if (!response?.ok) {
      router.push(`/login?next=${encodeURIComponent(`/?report=${type.toLowerCase()}`)}`);
      return;
    }
    setModalType(type);
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="site-shell" id="home">
        <header className="site-header">
          <div className="container nav-row">
            <Brand />
            <nav className="nav-links" aria-label="Main navigation">
              <a href="#how-it-works">How it works</a>
              <a href="#community-feed">Community finds</a>
              <a href="#safety">Your privacy</a>
              <a href="https://foundly-30-slide-tech-pitch-deck.ai.studio">User Manual</a>
              <Link href="/account">Sign in / Create account</Link>
            </nav>
            <Link className="button button-primary nav-cta" href="/account">Sign in / Create account <ArrowRight size={15} /></Link>
            <button className="mobile-menu" aria-label={mobileNavOpen ? "Close menu" : "Open menu"} aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen((open) => !open)}>
              {mobileNavOpen ? <X size={21} /> : <Menu size={21} />}
            </button>
          </div>
          <AnimatePresence>
            {mobileNavOpen && (
              <motion.nav className="mobile-nav" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} aria-label="Mobile navigation">
                <a onClick={() => setMobileNavOpen(false)} href="#how-it-works">How it works</a>
                <a onClick={() => setMobileNavOpen(false)} href="#community-feed">Community finds</a>
                <a onClick={() => setMobileNavOpen(false)} href="#safety">Your privacy</a>
                <a onClick={() => setMobileNavOpen(false)} href="https://foundly-30-slide-tech-pitch-deck.ai.studio">User Manual</a>
                <a onClick={() => setMobileNavOpen(false)} href="/account">Sign in / Create account <ArrowRight size={14} /></a>
              </motion.nav>
            )}
          </AnimatePresence>
        </header>

        <main>
          <section className="hero">
            <div className="container hero-grid">
              <div>
                <motion.div {...appear(0)}><span className="eyebrow"><i className="eyebrow-dot" /> COMMUNITY-POWERED, AI-ASSISTED</span></motion.div>
                <motion.h1 {...appear(0.08)}>Lost something?<br />Let&apos;s bring it <em>back.</em></motion.h1>
                <motion.p className="hero-copy" {...appear(0.16)}>A missing thing can feel like a big deal. Tell us what happened and let smart matching, helpful neighbors, and a little luck do their thing.</motion.p>
                <motion.div className="hero-actions" {...appear(0.23)}>
                  <button className="button button-primary" onClick={() => void startReport("LOST")}>I lost something <ArrowRight size={15} /></button>
                  <button className="button button-light" onClick={() => void startReport("FOUND")}>I found something <PackageCheck size={15} /></button>
                </motion.div>
                <motion.div className="trust-row" {...appear(0.3)}>
                  <div className="avatar-stack" aria-hidden="true"><i className="avatar">J</i><i className="avatar">M</i><i className="avatar">A</i><i className="avatar">+</i></div>
                  <span>Good neighbors make all the difference.</span>
                </motion.div>
              </div>
              <HeroArtwork />
            </div>
          </section>

          <section className="social-proof" aria-label="Foundly community at a glance">
            <div className="container proof-row">
              <div className="proof-stat"><div className="proof-icon"><Heart size={17} /></div><div><strong>People first</strong><span>neighbors help neighbors</span></div></div>
              <i className="proof-separator" />
              <div className="proof-stat"><div className="proof-icon"><ScanSearch size={17} /></div><div><strong>AI assisted</strong><span>photo detail scanning</span></div></div>
              <i className="proof-separator" />
              <div className="proof-stat"><div className="proof-icon"><ShieldCheck size={17} /></div><div><strong>privacy first</strong><span>your details stay yours</span></div></div>
              <i className="proof-separator" />
              <div className="proof-stat"><div className="proof-icon"><Award size={17} /></div><div><strong>Simple reports</strong><span>lost or found</span></div></div>
            </div>
          </section>

          <section className="section feed-section" id="community-feed">
            <div className="container">
                <motion.div className="section-header" {...appear()}>
                <div><span className="section-kicker">Live community activity</span><h2 className="section-title">Good things are finding<br />their way home.</h2><p className="section-subtitle">Recent public reports from Foundly members. Private details are never shown here.</p></div>
                <button className="button button-quiet" onClick={() => void startReport("FOUND")}>Add a found item <ArrowRight size={14} /></button>
              </motion.div>
              <div className="filters" role="group" aria-label="Filter community items">
                {(["ALL", "LOST", "FOUND"] as const).map((option) => <button key={option} className={`filter-chip ${filter === option ? "active" : ""}`} onClick={() => setFilter(option)} aria-pressed={filter === option}>{option === "ALL" ? "All updates" : option === "LOST" ? "Lost" : "Found"}</button>)}
              </div>
              <motion.div className="feed-grid" layout>
                <AnimatePresence mode="popLayout">
                  {visibleItems.map((item, index) => <FeedCard key={item.id} item={item} index={index} />)}
                </AnimatePresence>
                {visibleItems.length === 0 && <div className="feed-empty">{feedUnavailable ? "Live community reports are temporarily unavailable." : "No public reports have been shared yet."}</div>}
              </motion.div>
              <div className="section-center"><button className="button button-light" onClick={() => void startReport("LOST")}>Share what you&apos;re looking for <ArrowRight size={14} /></button></div>
            </div>
          </section>

          <section className="section how-section" id="how-it-works">
            <div className="container">
              <motion.div className="section-header" {...appear()}>
                <div><span className="section-kicker">Easy as 1, 2, found</span><h2 className="section-title">A few details.<br />A better chance.</h2></div>
                <p className="section-subtitle">No complicated forms or detective work. Share what you know and we&apos;ll help connect the dots.</p>
              </motion.div>
              <div className="steps-grid">
                <motion.article className="step-card" {...appear(0)}><span className="step-number">01</span><div className="step-icon"><Camera size={21} /></div><h3>Share a photo or a few words</h3><p>Tell us what went missing or what you found. A quick snapshot gives the search a helpful head start.</p><i className="step-connector"><ChevronRight size={20} /></i></motion.article>
                <motion.article className="step-card" {...appear(0.1)}><span className="step-number">02</span><div className="step-icon"><ScanSearch size={21} /></div><h3>Let AI look for the clues</h3><p>We pick out useful details and privately compare them with reports from your community.</p><i className="step-connector"><ChevronRight size={20} /></i></motion.article>
                <motion.article className="step-card" {...appear(0.2)}><span className="step-number">03</span><div className="step-icon"><Heart size={21} /></div><h3>Make a safe connection</h3><p>When things line up, you can verify ownership and arrange a handoff with confidence.</p></motion.article>
              </div>
            </div>
          </section>

          <section className="safety-band" id="safety">
            <div className="container safety-row">
              <div className="safety-copy"><span className="section-kicker">Kindness, with guardrails</span><h2>Helping things get home should feel safe.</h2><p>Your public post keeps the sensitive details to itself. Before anyone shares contact info or a pickup spot, a private ownership check helps make sure it&apos;s really yours.</p></div>
              <div className="safety-points">
                <div className="safety-point"><Check size={15} /> Private details stay hidden</div>
                <div className="safety-point"><Check size={15} /> Owner verification first</div>
                <div className="safety-point"><Check size={15} /> No public phone numbers</div>
                <div className="safety-point"><Check size={15} /> You control the handoff</div>
              </div>
            </div>
          </section>

          <section className="cta-section">
            <div className="container">
              <motion.div className="cta-card" {...appear()}>
                <div><h2>Let&apos;s turn a missing thing into a found story.</h2><p>It takes a minute to start. A neighbor might already have the answer.</p></div>
                <button className="button button-dark" onClick={() => void startReport("LOST")}>Start a report <ArrowDownRight size={15} /></button>
              </motion.div>
            </div>
          </section>
        </main>

        <footer className="site-footer">
          <div className="container footer-row"><Brand /><span>Made for the things that matter to you. © {getISTYearMonth(new Date()).year} Foundly</span><div className="footer-links"><a href="#how-it-works">How it works</a><Link href="/about">About</Link><Link href="/contact">Contact</Link><Link href="/refund-policy">Refunds</Link><Link href="/privacy-policy">Privacy policy</Link></div></div>
        </footer>
      </div>
      <AnimatePresence>{modalType && <SmartUploadModal initialType={modalType} onClose={() => setModalType(null)} />}</AnimatePresence>
    </MotionConfig>
  );
}

