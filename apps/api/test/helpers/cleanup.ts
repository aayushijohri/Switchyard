import { prisma } from '../../src/lib/db.js';

/**
 * Cleans up synthetic test organizations and users in strict reverse dependency order.
 * Runs `SET LOCAL switchyard.test_cleanup = 'true'` as DB superuser inside a transaction
 * so database-enforced append-only `audit_logs` triggers protect runtime & normal paths
 * while allowing test suites to clean up only their own synthetic test records.
 */
export async function cleanupTestOrgsAndUsers(orgIds: string[], userIds: string[]): Promise<void> {
  for (const orgId of orgIds) {
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL switchyard.test_cleanup = 'true'`);
        await tx.telemetrySample.deleteMany({ where: { environment: { project: { orgId } } } });
        await tx.analyticsIngestionBatch.deleteMany({ where: { environment: { project: { orgId } } } });
        await tx.evaluationCount.deleteMany({ where: { environment: { project: { orgId } } } });
        await tx.flagEvaluationActivity.deleteMany({ where: { environment: { project: { orgId } } } });
        await tx.rolloutGuardrail.deleteMany({ where: { project: { orgId } } });
        await tx.scheduledChange.deleteMany({ where: { orgId } });
        await tx.approvalRequest.deleteMany({ where: { orgId } });
        await tx.segment.deleteMany({ where: { project: { orgId } } });
        await tx.flagConfigRevision.deleteMany({ where: { flagEnvConfig: { flag: { project: { orgId } } } } });
        await tx.flagEnvironmentConfig.deleteMany({ where: { flag: { project: { orgId } } } });
        await tx.flag.deleteMany({ where: { project: { orgId } } });
        await tx.apiKey.deleteMany({ where: { environment: { project: { orgId } } } });
        await tx.auditLog.deleteMany({ where: { orgId } });
        await tx.environment.deleteMany({ where: { project: { orgId } } });
        await tx.project.deleteMany({ where: { orgId } });
        await tx.organizationInvitation.deleteMany({ where: { orgId } });
        await tx.membership.deleteMany({ where: { orgId } });
        await tx.organization.deleteMany({ where: { id: orgId } });
      });
    } catch (err) {
      console.warn(`[Test Cleanup Warning for Org ${orgId}]:`, err);
    }
  }

  for (const userId of userIds) {
    try {
      await prisma.refreshToken.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    } catch (err) {
      console.warn(`[Test Cleanup Warning for User ${userId}]:`, err);
    }
  }
}
