import { createEmailReferenceNumber, sendPlatformEmail } from "@/lib/platform-email";
import { prisma } from "@/lib/prisma";

type CourierDispatchEmail = {
  email: string;
  name: string;
  company: string;
  trackingCode: string;
  pickupAddress: string;
  deliveryAddress: string;
  itemTitle: string;
};

export async function emailCourierDispatch(input: CourierDispatchEmail) {
  const result = await sendPlatformEmail({
    to: input.email,
    recipientName: input.name,
    subject: `Foundly courier assignment ${input.trackingCode}`,
    text: `Hello ${input.name},\n\n${input.company} has been selected for a Foundly delivery.\n\nItem: ${input.itemTitle}\nReceipt / tracking reference: ${input.trackingCode}\nPickup: ${input.pickupAddress}\nDelivery: ${input.deliveryAddress}\n\nPlease confirm and arrange collection with the platform administrator.`,
  });
  const reference = result.referenceNumber || createEmailReferenceNumber();
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", accountStatus: { not: "BLOCKED" } }, select: { id: true } }).catch(() => []);
  if (admins.length) await prisma.notification.createMany({
    data: admins.map((admin) => ({
      userId: admin.id, channel: "EMAIL" as const,
      status: result.sent ? "SENT" as const : result.configured ? "FAILED" as const : "QUEUED" as const,
      destination: input.email, template: "COURIER_DISPATCH_ASSIGNMENT",
      title: `Courier assignment email ${result.sent ? "sent" : "attempted"} | SR ${reference}`,
      message: `Courier ${input.company} was emailed about tracking receipt ${input.trackingCode}. Service reference: SR ${reference}${result.reason ? `\n\nDelivery detail: ${result.reason}` : ""}`,
      href: "/admin#dispatches", sentAt: result.sent ? new Date() : null,
    })),
  }).catch(() => undefined);
  return result.sent;
}
