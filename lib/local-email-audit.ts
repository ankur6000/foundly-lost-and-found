import { getLocalDraft, saveLocalDraft } from "@/lib/local-first";

type DeliveryResult = {
  sent?: boolean;
  configured?: boolean;
  retryable?: boolean;
  status?: string;
  reason?: string | null;
  referenceNumber?: string | null;
};

type LocalWorkspacePayload = {
  notifications?: Array<Record<string, unknown>>;
  [key: string]: unknown;
};

function makeLocalReferenceNumber() {
  const values = crypto.getRandomValues(new Uint32Array(2));
  return `${String(values[0] % 1_000_000).padStart(6, "0")}${String(values[1] % 1_000_000).padStart(6, "0")}`;
}

/** Save local-preview email delivery details where the administrator can review them. */
export async function recordLocalEmailAudit(input: {
  delivery: DeliveryResult;
  recipient: string;
  recipientName?: string | null;
  subject: string;
  message: string;
  template: string;
  fieldsUpdated?: string[];
}) {
  const recipient = input.recipient.trim().toLowerCase();
  if (!recipient) return;

  const now = new Date().toISOString();
  const deliveryStatus = input.delivery.status
    || (input.delivery.sent ? "SENT" : input.delivery.retryable ? "RETRYABLE" : input.delivery.configured ? "FAILED" : "QUEUED");
  const referenceNumber = typeof input.delivery.referenceNumber === "string"
    && /^\d{12}$/.test(input.delivery.referenceNumber)
    ? input.delivery.referenceNumber
    : makeLocalReferenceNumber();
  const reference = referenceNumber ? `SR ${referenceNumber}` : null;
  const fields = [...new Set((input.fieldsUpdated ?? []).map((field) => field.trim()).filter(Boolean))];
  const title = `${input.subject.trim()}${reference ? ` | ${reference}` : ""}`;
  const auditMessage = [
    input.message.trim(),
    reference ? `Service reference: ${reference}` : null,
    fields.length ? `Fields updated: ${fields.join(", ")}` : null,
    input.delivery.reason ? `Delivery detail: ${input.delivery.reason}` : null,
  ].filter(Boolean).join("\n\n");
  const id = referenceNumber ? `local-email-${referenceNumber}` : `local-email-${crypto.randomUUID()}`;
  const notification = {
    id,
    channel: "EMAIL",
    status: deliveryStatus,
    destination: recipient,
    template: input.template,
    title,
    message: auditMessage,
    href: null,
    readAt: null,
    sentAt: input.delivery.sent ? now : null,
    createdAt: now,
    user: { name: input.recipientName ?? null, email: recipient },
  };

  const existing = await getLocalDraft<LocalWorkspacePayload>("admin-workspace").catch(() => null);
  const workspace = existing?.payload ?? {};
  const notifications = Array.isArray(workspace.notifications) ? workspace.notifications : [];
  await saveLocalDraft("admin-workspace", "admin-workspace", {
    ...workspace,
    notifications: [notification, ...notifications.filter((row) => row.id !== id)],
  });
  if (typeof window !== "undefined") window.dispatchEvent(new Event("foundly:email-audit-updated"));
}
