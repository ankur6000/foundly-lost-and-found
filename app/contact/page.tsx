import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Contact Foundly",
  description: "Contact Ankur Upadhyay about Foundly support, privacy, or policies.",
};

export default function ContactPage() {
  return (
    <LegalPage
      eyebrow="Get in touch"
      title="We’re here to help."
      summary="For questions about Foundly, account support, privacy, or policies, contact Ankur Upadhyay."
    >
      <section className="legal-section legal-email-section">
        <span className="section-kicker">Email</span>
        <h2>Ankur Upadhyay</h2>
        <p>
          Send your message to{" "}
          <a href="mailto:upadhyayankur@gmail.com">upadhyayankur@gmail.com</a>. This address can
          be used for general enquiries, account support, privacy requests, and questions about
          Foundly policies.
        </p>
        <a className="button button-primary legal-mail-button" href="mailto:upadhyayankur@gmail.com">
          Email Ankur <span aria-hidden="true">↗</span>
        </a>
      </section>
      <section className="legal-section">
        <h2>Help us respond safely</h2>
        <p>
          Include a short description of the issue and, if relevant, a report or claim reference.
          Please do not email your password, one-time codes, identity documents, private claim
          evidence, or someone’s exact address. Foundly support will not ask you to disclose your
          password or verification code.
        </p>
      </section>
      <section className="legal-section">
        <h2>Privacy and account requests</h2>
        <p>
          To ask about the personal information associated with your account, request a correction,
          or ask about deletion, email us from the address associated with your account when
          possible. We may need to verify that you control the account before discussing private
          information.
        </p>
      </section>
    </LegalPage>
  );
}
