import { NotificationStatus, NotificationType, Prisma, SkillSelfAssessmentStatus } from "@prisma/client";

import { ensureScopeMembers } from "@/modules/members/infrastructure/member-scope-repository";
import { getDirectLeaderIds, getOrganization, getUsers } from "@/server/platform/directory";
import { prisma } from "@/server/db/prisma";

const pending = SkillSelfAssessmentStatus.PENDING;
const requestType = NotificationType.SKILL_ASSESSMENT_REQUESTED;

export async function resolveApprovalRecipients(memberId: string, platformUserId: string) {
  const leaderIds = await getDirectLeaderIds(platformUserId);
  const users = leaderIds.length
    ? await getUsers(leaderIds)
    : new Map([...((await getOrganization(platformUserId)).members)]
        .filter(([, user]) => user.role === "ADMIN"));
  for (const [id, user] of users) {
    if (id === platformUserId || user.status !== "ACTIVE") users.delete(id);
  }
  return (await ensureScopeMembers(users)).map((member) => member.id).filter((id) => id !== memberId);
}

export async function lockApprovalNotifications(tx: Prisma.TransactionClient, memberId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('approval-notification'), hashtext(${memberId}))`;
}

/** The job uses the same recipients as submission; history and user-marked read receipts stay intact. */
export async function reconcileApprovalNotifications() {
  const applicants = await prisma.member.findMany({
    where: { selfAssessments: { some: { status: pending } } },
    select: { id: true, platformUserId: true }
  });

  for (const applicant of applicants) {
    if (!applicant.platformUserId) continue;
    let recipientIds: string[];
    try {
      recipientIds = await resolveApprovalRecipients(applicant.id, applicant.platformUserId);
    } catch {
      // A directory failure does not imply that the current recipients lost their assignment.
      continue;
    }
    await prisma.$transaction(async (tx) => {
      await lockApprovalNotifications(tx, applicant.id);
      const current = await tx.skillSelfAssessment.findFirst({
        where: { status: pending, memberId: applicant.id },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, createdAt: true }
      });
      if (!current) return;

      const requests = await tx.notification.findMany({
        where: {
          type: requestType,
          skillSelfAssessment: {
            memberId: applicant.id,
            // The first assessment of a batch may be reviewed while another one is still pending.
            createdAt: { gte: current.createdAt }
          }
        },
        select: { id: true, recipientMemberId: true }
      });
      const next = new Set(recipientIds);
      const obsolete = requests.filter((request) => !next.has(request.recipientMemberId));
      if (obsolete.length) {
        // Keep the old message in history, but remove the expired request's approval link.
        await tx.notification.updateMany({
          where: { id: { in: obsolete.map((request) => request.id) } },
          data: { skillSelfAssessmentId: null }
        });
        await tx.notification.updateMany({
          where: { id: { in: obsolete.map((request) => request.id) }, status: NotificationStatus.UNREAD },
          data: { status: NotificationStatus.READ, readAt: new Date() }
        });
      }

      const existing = new Set(requests.map((request) => request.recipientMemberId));
      const missing = recipientIds.filter((id) => !existing.has(id));
      if (!missing.length) return;
      const count = await tx.skillSelfAssessment.count({
        where: { memberId: applicant.id, status: pending }
      });
      if (count === 0) return;
      await tx.notification.createMany({
        data: missing.map((recipientMemberId) => ({
          recipientMemberId,
          actorMemberId: applicant.id,
          type: requestType,
          skillSelfAssessmentId: current.id,
          title: "スキル申請の承認引き継ぎ",
          body: `承認待ちのスキル申請が${count}件あります。`
        }))
      });
    });
  }
}
