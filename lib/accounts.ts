import { prisma } from "@/lib/prisma";

/** Physically remove owned and identifying records while respecting item/agreement foreign keys. */
export async function deleteAccountCompletely(userId: string) {
  return prisma.$transaction(async (tx) => {
    const ownedItems = await tx.item.findMany({ where: { reporterId: userId }, select: { id: true } });
    const itemIds = ownedItems.map((item) => item.id);
    await tx.handoffAgreement.deleteMany({
      where: {
        OR: [
          { giverUserId: userId },
          { receiverUserId: userId },
          { createdByUserId: userId },
          { lostItemId: { in: itemIds } },
          { foundItemId: { in: itemIds } },
        ],
      },
    });
    await tx.claim.deleteMany({ where: { claimantId: userId } });
    if (itemIds.length) await tx.item.deleteMany({ where: { id: { in: itemIds } } });
    await tx.user.delete({ where: { id: userId } });
    return { deletedItems: itemIds.length };
  });
}
