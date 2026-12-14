import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Learn how Foundly collects, uses, protects, and shares personal information.",
};

export default function PrivacyPolicyPage() {
  return (
    <LegalPage
      eyebrow="Your information"
      title="Privacy policy"
      summary="This policy explains how Foundly handles information when you use the website and its lost-and-found features."
    >
      <section className="legal-section">
        <h2>1. Who this policy covers</h2>
        <p>
          “Foundly,” “we,” and “us” refer to the Foundly service maintained by Ankur Upadhyay. This
          policy covers information handled through the Foundly website and related account,
          reporting, matching, claim, support, and handoff features. The policy may need to be
          updated if the service or its providers change.
        </p>
      </section>
      <section className="legal-section">
        <h2>2. Information you provide</h2>
        <ul>
          <li>Account and profile details, such as your name, email address, phone number, and profile photo.</li>
          <li>Lost-and-found report details, including item descriptions, photos, category, distinguishing marks, and location information.</li>
          <li>Claim and return information, such as private ownership evidence, live verification captures and results, agreement signatures, and courier details when those features are used.</li>
          <li>Identity-document files you choose to submit for supported name-reading or account-verification features.</li>
          <li>Messages, complaints, and support requests that you send through the service.</li>
        </ul>
      </section>
      <section className="legal-section">
        <h2>3. Information collected by the service</h2>
        <p>
          Foundly processes account and session identifiers to keep you signed in and protect
          account actions. Session records may include browser or device details, timestamps, and
          network information. Location is requested only for features that need it or when you
          choose to enable session location history; your browser may ask permission, and you can
          turn off session location history in account settings.
        </p>
        <p>
          The essential <code>foundly_session</code> cookie supports sign-in. It is HTTP-only,
          uses SameSite=Lax, and is marked Secure in production. The site may also use browser
          storage for limited interface state or local preview data.
        </p>
      </section>
      <section className="legal-section">
        <h2>4. How we use information</h2>
        <p>We use information as needed to:</p>
        <ul>
          <li>Create and protect accounts, authenticate members, and provide requested features.</li>
          <li>Publish reports, suggest possible lost-and-found matches, and send relevant notices.</li>
          <li>Support claims, verification, item-holder review, agreements, and return coordination.</li>
          <li>Respond to support requests, investigate misuse, maintain service reliability, and meet legal obligations.</li>
          <li>Process information through an enabled third-party feature that you choose to use.</li>
        </ul>
        <p>
          Matching uses report details and approximate location to rank candidates. A match score
          is a suggestion, not proof of ownership or a decision to approve a claim.
        </p>
      </section>
      <section className="legal-section">
        <h2>5. Public and private information</h2>
        <p>
          If you publish a report, the selected report details and public image may be visible to
          other members or website visitors, depending on the report’s status and the feature being
          used. Foundly aims to keep exact addresses, contact details, private claim evidence, and
          raw OCR text out of public report views. Public photos may be processed to mask detected
          sensitive text, but you should review images before publishing and avoid including
          information you do not want others to see.
        </p>
        <p>
          Claim details and handoff information may be shared with the members involved in that
          claim or return, authorized support staff, or administrators who need access to perform
          their duties. Do not include unnecessary sensitive details in public reports or messages.
        </p>
      </section>
      <section className="legal-section">
        <h2>6. AI and other service providers</h2>
        <p>
          Optional features may send limited information to providers that help deliver them. For
          example, item-photo analysis and the assistant may use Groq; explicit image-generation
          requests may send the text prompt to Gemini; supported identity-document name reading may
          use Groq or an OpenAI fallback; Google may provide sign-in or geocoding; email providers
          deliver account and service messages; and a configured courier may receive delivery
          details when you request shipping.
        </p>
        <p>
          Providers process information under their own terms and privacy practices. Their location,
          retention, and processing rules may differ from Foundly’s. We do not train a custom
          matching model on report images: candidate ranking is based on structured report details
          and approximate location. We do not sell members’ personal information.
        </p>
        <p>
          Live face and liveness checks are processed by Foundly’s verification service for the
          claim flow; they are not used to search faces across public reports. When a feature sends
          information to an external provider, that provider handles it under its own terms.
        </p>
      </section>
      <section className="legal-section">
        <h2>7. How long information is kept</h2>
        <p>
          Information is kept for as long as needed to provide the service, complete a claim or
          return, meet operational and legal needs, or resolve a dispute. Temporary photo-analysis
          records are designed to expire after 30 minutes. Routine maintenance may remove accounts
          that have not logged in for more than 90 days. Deletion from the live service may not
          immediately remove copies in backups, email inboxes, logs, or third-party provider
          systems.
        </p>
      </section>
      <section className="legal-section">
        <h2>8. Security</h2>
        <p>
          Foundly uses access controls and encrypts selected sensitive information at rest. No
          website or storage system can be guaranteed completely secure. Use a unique password,
          keep verification codes private, and contact us if you believe your account or information
          has been exposed.
        </p>
      </section>
      <section className="legal-section">
        <h2>9. Your choices and requests</h2>
        <p>
          You can manage information through the account features available to you and can ask us
          about access, correction, or deletion by emailing{" "}
          <a href="mailto:upadhyayankur@gmail.com">upadhyayankur@gmail.com</a>. We may ask you to
          verify account control before responding. We may retain or restrict information where
          needed for security, legal, or operational reasons. Your rights depend on the laws that
          apply to you.
        </p>
      </section>
      <section className="legal-section">
        <h2>10. Children’s privacy</h2>
        <p>
          If you are a parent or guardian and believe a child has submitted personal information
          through Foundly, contact us so we can review the situation and respond as appropriate.
        </p>
      </section>
      <section className="legal-section">
        <h2>11. Changes and contact</h2>
        <p>
          We may update this policy as Foundly changes. The date at the top of the page indicates
          when it was last revised. Questions or privacy requests can be sent to Ankur Upadhyay at{" "}
          <a href="mailto:upadhyayankur@gmail.com">upadhyayankur@gmail.com</a>.
        </p>
      </section>
    </LegalPage>
  );
}
