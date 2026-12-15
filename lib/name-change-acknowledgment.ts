export type NameChangeEmailDetail = { label: string; value: string };

export function buildNameChangeAcknowledgment(input: {
  memberName: string;
  previousName: string;
  requestedName: string;
  status: string;
  note?: string | null;
}) {
  const rejected = /reject/i.test(input.status);
  const pending = !rejected && /pending|review/i.test(input.status);
  const outcome = pending
    ? "Your request has been received and is awaiting administrator review. Your account name has not been changed yet."
    : rejected
      ? "The review is complete and the requested name was not applied to your account."
      : "The requested name has been approved and is now recorded on your Foundly profile.";
  const details: NameChangeEmailDetail[] = [
    { label: "Previous name", value: input.previousName },
    { label: "Requested name", value: input.requestedName },
    { label: "Decision", value: input.status },
  ];
  const text = [
    `Dear ${input.memberName || input.requestedName},`,
    "This letter acknowledges the name-change activity recorded for your Foundly account. Keep the attached PDF with your account records.",
    outcome,
    input.note?.trim() || null,
    "The PDF includes your saved profile signature when one was available, together with the Foundly system sign-off.",
  ].filter(Boolean).join("\n\n");
  const systemSignoff = {
    name: "Foundly Account Services",
    role: "Electronically issued by the Foundly system",
    note: "Automated issuer mark; not a handwritten or cryptographic signature.",
  };
  return { text, details, systemSignoff };
}
