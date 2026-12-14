import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "About Foundly",
  description: "Learn about Foundly, a community-powered lost-and-found platform.",
};

export default function AboutPage() {
  return (
    <LegalPage
      eyebrow="Who we are"
      title="Good things find their way back."
      summary="Foundly helps people report lost and found belongings, discover useful leads, and coordinate thoughtful returns."
    >
      <section className="legal-section">
        <h2>Our purpose</h2>
        <p>
          Losing something important can be stressful. Foundly gives communities a shared place to
          post clear lost-and-found reports and help the right people connect. The goal is simple:
          make it easier for a helpful find to become a safe return.
        </p>
      </section>
      <section className="legal-section">
        <h2>How Foundly helps</h2>
        <p>
          Members can describe an item, add a photo, and review possible matches. Matching ranks
          reports using details such as category, description, distinguishing marks, and approximate
          location. Photo analysis can suggest item details, but it does not decide whether a report
          is a match or establish who owns an item.
        </p>
        <p>
          Claims, identity checks, item-holder decisions, and handoffs are separate steps. People
          remain responsible for reviewing information and deciding whether and how to arrange a
          return.
        </p>
      </section>
      <section className="legal-section">
        <h2>Built with care</h2>
        <p>
          Foundly aims to keep public reports useful without exposing private claim details, exact
          addresses, or contact information. Members should share only what is needed and use the
          private claim process for ownership evidence.
        </p>
      </section>
      <section className="legal-section">
        <h2>Project contact</h2>
        <p>
          Foundly is maintained by Ankur Upadhyay. For questions, feedback, or support, visit the{" "}
          <Link href="/contact">Contact page</Link> or email{" "}
          <a href="mailto:upadhyayankur@gmail.com">upadhyayankur@gmail.com</a>.
        </p>
      </section>
    </LegalPage>
  );
}
