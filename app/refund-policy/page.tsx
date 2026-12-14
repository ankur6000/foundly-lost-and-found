import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Refund Policy",
  description: "Foundly’s policy for product refunds and payments.",
};

export default function RefundPolicyPage() {
  return (
    <LegalPage
      eyebrow="Payments and returns"
      title="Refund policy"
      summary="Foundly is a community lost-and-found service. It does not currently sell products or process product payments."
    >
      <section className="legal-section">
        <h2>Products listed by members</h2>
        <p>
          Items shown in Foundly reports are member-reported lost or found property; they are not
          products sold by Foundly. Foundly does not currently provide product checkout or collect
          payment for those items. Because Foundly does not sell these products, Foundly cannot
          issue a refund of a product price.
        </p>
        <p>
          No product refund requests are entertained by Foundly for purchases, exchanges, or other
          payment arrangements made directly between members or outside the website. Those
          arrangements are not processed or guaranteed by Foundly. Contact the other party directly
          about a transaction arranged independently.
        </p>
      </section>
      <section className="legal-section">
        <h2>Foundly services</h2>
        <p>
          The website does not currently offer a paid subscription or product-payment checkout. If
          Foundly introduces a paid service in the future, the applicable price, service terms, and
          cancellation or refund conditions will be shown before payment is requested.
        </p>
      </section>
      <section className="legal-section">
        <h2>Questions</h2>
        <p>
          For questions about this policy, contact{" "}
          <a href="mailto:upadhyayankur@gmail.com">upadhyayankur@gmail.com</a>. Nothing in this
          policy is intended to exclude consumer rights that cannot be limited under applicable law.
        </p>
      </section>
    </LegalPage>
  );
}
