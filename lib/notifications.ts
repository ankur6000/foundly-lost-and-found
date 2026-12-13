import { createHash } from "node:crypto";
import { NotificationChannel, NotificationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createEmailReferenceNumber, sendPlatformEmailBatch, type PlatformEmailAttachment, type PlatformEmailInput, type PlatformEmailResult, type PlatformNewsletter } from "@/lib/platform-email";
import { generateCommunityNewsletterPdf } from "@/lib/community-newsletter-pdf";

export async function notifyUsers(userIds: string[], input: { title: string; message: string; href?: string | null; template: string; createdById?: string | null; inApp?: boolean; attachments?: PlatformEmailAttachment[]; attachmentsRequired?: boolean; fieldsUpdated?: string[]; emailDetails?: { label: string; value: string }[]; emailSystemSignoff?: { name: string; role: string; note?: string }; newsletter?: PlatformNewsletter; itemId?: string | null; matchId?: string | null; referenceNumber?: string }) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return { eligible: 0, sent: 0, queued: 0, failed: 0 };
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, name: true, city: true } });
  const base = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const references = users.map((_, index) => index === 0 && input.referenceNumber && /^\d{12}$/.test(input.referenceNumber) ? input.referenceNumber : createEmailReferenceNumber());
  const personalize = (value: string, user: typeof users[number]) => value.replace(/\{\{\s*(name|city|email)\s*\}\}/gi, (_token, field: string) => {
    const key = field.toLowerCase();
    return key === "name" ? user.name || "Foundly member" : key === "city" ? user.city || "your area" : user.email;
  });
  const createEmailInput = (user: typeof users[number], index: number, attachments?: PlatformEmailAttachment[]) => ({
    to: user.email,
    recipientName: user.name || "Foundly member",
    subject: input.template === "ADMIN_NEWSLETTER" ? personalize(input.title, user) : `Foundly update: ${personalize(input.title, user)}`,
    text: `Hello ${user.name || "Foundly member"},\n\n${personalize(input.message, user)}\n\n${input.href ? `Open your Foundly dashboard: ${new URL(input.href, base).toString()}` : "Sign in to Foundly to review this update."}`,
    referenceNumber: references[index],
    fieldsUpdated: input.fieldsUpdated,
    details: input.emailDetails,
    systemSignoff: input.emailSystemSignoff,
    newsletter: input.newsletter,
    ...(input.href ? { action: { label: "Open Foundly", url: input.href } } : {}),
    ...(attachments?.length ? { attachments } : {}),
  });
  let deliveries: Awaited<ReturnType<typeof sendPlatformEmailBatch>> = [];
  if (input.newsletter && input.attachmentsRequired) {
    const parsedGeneratedAt = input.newsletter.generatedAt ? new Date(input.newsletter.generatedAt) : new Date();
    const generatedAt = Number.isFinite(parsedGeneratedAt.getTime()) ? parsedGeneratedAt : new Date();
    const filename = `Foundly-Community-Newsletter-${generatedAt.toISOString().slice(0, 10)}.pdf`;
    for (let offset = 0; offset < users.length; offset += 10) {
      const emailInputs = await Promise.all(users.slice(offset, offset + 10).map(async (user, localIndex) => {
        const index = offset + localIndex;
        const pdf = await generateCommunityNewsletterPdf(input.newsletter!, generatedAt, user.name || "Foundly member");
        const existingAttachments = (input.attachments ?? []).filter((attachment) => attachment.contentType !== "application/pdf");
        return createEmailInput(user, index, [...existingAttachments, { filename, content: pdf, contentType: "application/pdf" }]);
      }));
      deliveries.push(...await sendPlatformEmailBatch(emailInputs));
    }
  } else if (input.attachmentsRequired && !input.attachments?.length) {
    deliveries = users.map((_, index) => ({ sent: false, configured: true, reason: "The required PDF could not be prepared.", referenceNumber: references[index] }));
  } else {
    deliveries = await sendPlatformEmailBatch(users.map((user, index) => createEmailInput(user, index, input.attachments)));
  }
  const sentAt = new Date();
  await prisma.notification.createMany({
    data: users.flatMap((user, index) => {
      const memberTitle = personalize(input.title, user);
      const memberMessage = personalize(input.message, user);
      const common = { userId: user.id, itemId: input.itemId ?? null, matchId: input.matchId ?? null, destination: user.email, template: input.template, title: memberTitle, message: memberMessage, href: input.href ?? null, createdById: input.createdById ?? null };
      const reference = deliveries[index]?.referenceNumber || references[index];
      const newsletterText = input.newsletter?.stats.length ? [`FOUNDLY COMMUNITY IMPACT`, ...input.newsletter.stats.slice(0, 8).map((stat) => `${stat.label}: ${Math.max(0, Math.floor(stat.value)).toLocaleString("en-US")}`)].join("\n") : "";
      const registrationTrendText = input.newsletter?.registrationTrend?.length ? ["MEMBER REGISTRATIONS (LAST 6 MONTHS)", ...input.newsletter.registrationTrend.slice(-6).map((month) => `${month.label}: ${Math.max(0, Math.floor(month.value)).toLocaleString("en-US")}`)].join("\n") : "";
      const emailMessage = [memberMessage, newsletterText, registrationTrendText, `Service reference: SR ${reference}`, ...(input.fieldsUpdated?.length ? [`Fields updated: ${input.fieldsUpdated.join(", ")}`] : [])].filter(Boolean).join("\n\n");
      const canRetryFromRecord = (!input.attachments?.length && !input.attachmentsRequired)
        || (input.template === "ADMIN_NEWSLETTER" && Boolean(input.newsletter))
        || (input.template === "FOUND_ITEM_PHOTO_ALERT" && Boolean(input.itemId));
      const shouldQueue = canRetryFromRecord && (!deliveries[index]?.configured || Boolean(deliveries[index]?.retryable));
      return [
        ...(input.inApp === false ? [] : [{ ...common, channel: NotificationChannel.PUSH, status: NotificationStatus.SENT, sentAt }]),
        { ...common, title: `${memberTitle} | SR ${reference}`, message: emailMessage, channel: NotificationChannel.EMAIL, status: deliveries[index]?.sent ? NotificationStatus.SENT : shouldQueue ? NotificationStatus.QUEUED : NotificationStatus.FAILED, sentAt: deliveries[index]?.sent ? sentAt : null },
      ];
    }),
  });
  return {
    eligible: users.length,
    sent: deliveries.filter((delivery) => delivery.sent).length,
    queued: deliveries.filter((delivery) => !delivery.sent && (!delivery.configured || delivery.retryable) && ((!input.attachments?.length && !input.attachmentsRequired) || (input.template === "ADMIN_NEWSLETTER" && Boolean(input.newsletter)))).length,
    failed: deliveries.filter((delivery) => !delivery.sent && !delivery.retryable && (delivery.configured || Boolean(input.attachments?.length) || Boolean(input.attachmentsRequired))).length,
  };
}

/** Retries queued email records, rebuilding generated attachments from persisted records. */
export async function retryQueuedNotificationEmails() {
  const pending = await prisma.notification.findMany({
    where: { channel: NotificationChannel.EMAIL, status: NotificationStatus.QUEUED },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: {
      id: true, itemId: true, destination: true, title: true, message: true, href: true, template: true, createdAt: true,
      user: { select: { name: true } },
      item: { select: { publicImageData: true, publicImageMime: true } },
    },
  });
  if (!pending.length) return { eligible: 0, sent: 0, remaining: await prisma.notification.count({ where: { channel: NotificationChannel.EMAIL, status: NotificationStatus.QUEUED } }) };

  const idempotencyKey = `foundly-notifications-${createHash("sha256").update(pending.map(({ id }) => id).join(",")).digest("hex")}`;
  const deliveries: (PlatformEmailResult | undefined)[] = Array(pending.length);
  for (let offset = 0; offset < pending.length; offset += 10) {
    const batch = pending.slice(offset, offset + 10);
    const sendable: { index: number; input: PlatformEmailInput }[] = [];
    for (const [batchIndex, notification] of batch.entries()) {
      const blocks = notification.message.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
      const impactBlock = blocks.find((block) => block.startsWith("FOUNDLY COMMUNITY IMPACT\n"));
      const trendBlock = blocks.find((block) => block.startsWith("MEMBER REGISTRATIONS (LAST 6 MONTHS)\n"));
      const readRows = (block: string | undefined) => (block?.split("\n").slice(1) ?? []).map((line) => {
        const match = line.match(/^(.{1,70}):\s*([\d,]+)$/);
        return match ? { label: match[1].trim(), value: Number(match[2].replace(/,/g, "")) } : null;
      }).filter((row): row is { label: string; value: number } => Boolean(row && Number.isFinite(row.value) && row.value >= 0)).slice(0, 8);
      const stats = readRows(impactBlock);
      const registrationTrend = readRows(trendBlock).slice(-6);
      const isNewsletter = notification.template === "ADMIN_NEWSLETTER" && stats.length > 0;
      const message = blocks.filter((block) => block !== impactBlock && block !== trendBlock && !/^Service reference:\s*SR\s*\d{12}$/i.test(block) && !/^Fields updated:/i.test(block)).join("\n\n");
      const newsletter: PlatformNewsletter | undefined = isNewsletter ? {
        generatedAt: notification.createdAt.toISOString(),
        intro: "Here is the latest progress from the Foundly community. Thank you for helping reunite people with the belongings they value.",
        stats,
        registrationTrend,
      } : undefined;
      const attachments: PlatformEmailAttachment[] = newsletter ? [{
        filename: `Foundly-Community-Newsletter-${notification.createdAt.toISOString().slice(0, 10)}.pdf`,
        content: await generateCommunityNewsletterPdf(newsletter, notification.createdAt, notification.user.name || "Foundly member"),
        contentType: "application/pdf",
      }] : notification.template === "FOUND_ITEM_PHOTO_ALERT" && notification.item?.publicImageData && notification.item.publicImageMime ? [{
        filename: `foundly-found-item-${notification.itemId?.slice(-8) || "photo"}.${notification.item.publicImageMime === "image/png" ? "png" : notification.item.publicImageMime === "image/webp" ? "webp" : "jpg"}`,
        content: Buffer.from(notification.item.publicImageData),
        contentType: notification.item.publicImageMime,
      }] : [];
      // The alert promises a photo. Keep it queued if the source image is unavailable.
      if (notification.template === "FOUND_ITEM_PHOTO_ALERT" && !attachments.length) continue;
      sendable.push({ index: offset + batchIndex, input: {
        to: notification.destination,
        recipientName: notification.user.name || "Foundly member",
        subject: `Foundly update: ${notification.title}`,
        referenceNumber: notification.title.match(/\bSR\s*(\d{12})\b/i)?.[1],
        text: message || notification.message,
        ...(newsletter ? { newsletter } : {}),
        ...(attachments?.length ? { attachments } : {}),
        ...(notification.href ? { action: { label: "Open Foundly", url: notification.href } } : {}),
      } });
    }
    if (sendable.length) {
      const sent = await sendPlatformEmailBatch(sendable.map((entry) => entry.input), `${idempotencyKey}-${offset}`);
      sendable.forEach((entry, index) => { deliveries[entry.index] = sent[index]; });
    }
  }
  const sentAt = new Date();
  await Promise.all(pending.map((notification, index) => deliveries[index]?.sent
    ? prisma.notification.updateMany({ where: { id: notification.id, status: NotificationStatus.QUEUED }, data: { status: NotificationStatus.SENT, sentAt } })
    : Promise.resolve(null)));
  return {
    eligible: pending.length,
    sent: deliveries.filter((delivery) => delivery?.sent).length,
    remaining: await prisma.notification.count({ where: { channel: NotificationChannel.EMAIL, status: NotificationStatus.QUEUED } }),
  };
}

export function itemAge(createdAt: Date, status: string, hasApprovedClaim: boolean) {
  const ageDays = Math.max(0, Math.floor((Date.now() - createdAt.getTime()) / 86_400_000));
  if (status === "RETURNED" || hasApprovedClaim) return { ageDays, ageBand: "green" as const };
  return { ageDays, ageBand: ageDays > 30 ? "red" as const : ageDays >= 7 ? "yellow" as const : "green" as const };
}
