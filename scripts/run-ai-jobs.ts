import "dotenv/config";

import { runAiJobs } from "../src/modules/ai-evaluation/application/ai-job-runner";
import { reconcileApprovalNotifications } from "../src/modules/members/infrastructure/approval-notification-repository";
import { prisma, runWithTenant } from "../src/server/db/prisma";

try {
  await runAiJobs();
  const tenants = await prisma.hubTenant.findMany({ select: { id: true } });
  for (const { id } of tenants) {
    try {
      await runWithTenant(id, reconcileApprovalNotifications);
    } catch (error) {
      console.error("Approval notification reconciliation failed", { tenantId: id, error });
      process.exitCode = 1;
    }
  }
} finally {
  await prisma.$disconnect();
}
