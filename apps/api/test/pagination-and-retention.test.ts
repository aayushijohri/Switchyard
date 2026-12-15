import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../src/lib/db.js';
import { runRetentionCleanup } from '../src/lib/retention.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { flagsService } from '../src/modules/flags/flags.service.js';
import { apiKeysService } from '../src/modules/apikeys/apikeys.service.js';
import { guardrailsService } from '../src/modules/guardrails/guardrails.service.js';
import { cleanupTestOrgsAndUsers } from './helpers/cleanup.js';

describe('Stage 5 Integration — 520-Record Cursor Pagination, Retention Cleanup & Check Constraints (Items W, X)', () => {
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;
  });

  afterAll(async () => {
    await cleanupTestOrgsAndUsers(createdOrgIds, createdUserIds);
  });

  it('Item W: Traverses 520 seeded flags and 65 API keys via cursor pagination with zero duplicates or gaps', async () => {
    const owner = await authService.signup({
      name: 'Scale Owner',
      email: `scale-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Scale Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);

    const project = await prisma.project.findFirstOrThrow({
      where: { orgId: owner.organization.id },
    });
    const envs = await prisma.environment.findMany({ where: { projectId: project.id } });
    const prodEnv = envs.find((e) => e.key === 'production')!;

    // Seed 520 flags with deterministic timestamps to test full tie-broken cursor traversal
    const totalFlags = 520;
    const baseMs = Date.now() - 1_000_000;
    const flagRows = Array.from({ length: totalFlags }, (_, i) => ({
      id: randomUUID(),
      projectId: project.id,
      key: `scale-flag-${String(i).padStart(4, '0')}`,
      name: `Scale Flag ${i}`,
      kind: 'boolean',
      salt: `salt_${i}`,
      variants: [
        { key: 'true', value: true },
        { key: 'false', value: false },
      ],
      tags: ['scale'],
      createdBy: owner.user.id,
      createdAt: new Date(baseMs + Math.floor(i / 4) * 1000), // deliberate identical timestamps every 4 rows
    }));

    await prisma.flag.createMany({ data: flagRows });

    await prisma.flagEnvironmentConfig.createMany({
      data: flagRows.flatMap((f) =>
        envs.map((env) => ({
          id: randomUUID(),
          flagId: f.id,
          environmentId: env.id,
          enabled: false,
          config: {
            offVariant: 'false',
            fallthrough: { type: 'variant', variant: 'false' },
            rules: [],
          },
          version: 1,
        }))
      ),
    });

    // Traverse every page of flags with limit=50
    const seenFlagIds = new Set<string>();
    const seenFlagKeys = new Set<string>();
    let cursor: string | undefined;
    let pages = 0;

    do {
      const page = await flagsService.listFlags(owner.organization.id, project.key, {
        limit: '50',
        cursor,
      });
      pages++;
      for (const item of page.items) {
        expect(seenFlagIds.has(item.id)).toBe(false);
        seenFlagIds.add(item.id);
        seenFlagKeys.add(item.key);
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor);

    expect(pages).toBe(11); // 10 * 50 + 20
    expect(seenFlagIds.size).toBe(totalFlags);
    expect(seenFlagKeys.size).toBe(totalFlags);

    // Seed 65 API keys and traverse cursor pages of size 20
    await prisma.apiKey.createMany({
      data: Array.from({ length: 65 }, (_, i) => ({
        id: randomUUID(),
        environmentId: prodEnv.id,
        type: i % 2 === 0 ? 'server' : 'client',
        name: `Scale Key ${i}`,
        prefix: `sy_srv_${String(i).padStart(4, '0')}`,
        keyHash: `scale_hash_${randomUUID()}_${i}`,
        createdBy: owner.user.id,
        createdAt: new Date(baseMs + Math.floor(i / 3) * 1000),
      })),
    });

    const seenKeyIds = new Set<string>();
    let keyCursor: string | undefined;
    let keyPages = 0;
    do {
      const page = await apiKeysService.listKeys(owner.organization.id, project.key, prodEnv.key, {
        limit: '20',
        cursor: keyCursor,
      });
      keyPages++;
      for (const item of page.items) {
        expect(seenKeyIds.has(item.id)).toBe(false);
        seenKeyIds.add(item.id);
      }
      keyCursor = page.nextCursor ?? undefined;
    } while (keyCursor);

    expect(keyPages).toBe(4);
    expect(seenKeyIds.size).toBe(65);

    // Batch guardrails listing returns cursor + batched telemetry without error
    await guardrailsService.createGuardrail(
      owner.organization.id,
      project.key,
      {
        name: 'Scale Guard 1',
        flagKey: 'scale-flag-0000',
        envKey: prodEnv.key,
        metricName: 'error_rate',
        operator: 'gt',
        threshold: 0.05,
        minSampleSize: 20,
        windowMinutes: 15,
        action: 'pause',
        enabled: true,
      },
      owner.user.id
    );

    const guardPage = await guardrailsService.listGuardrails(owner.organization.id, project.key, undefined, {
      limit: '10',
    });
    expect(guardPage.items.length).toBe(1);
    expect(guardPage.nextCursor).toBeNull();
  });

  it('Item X: Bounded retention cleanup deletes expired ephemeral records while preserving fresh rows and audit logs', async () => {
    const owner = await authService.signup({
      name: 'Retention Owner',
      email: `ret-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Retention Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);

    const project = await prisma.project.findFirstOrThrow({ where: { orgId: owner.organization.id } });
    const env = await prisma.environment.findFirstOrThrow({ where: { projectId: project.id, key: 'production' } });
    const flag = await flagsService.createFlag(
      owner.organization.id,
      project.key,
      {
        name: 'Retention Flag',
        key: 'retention-flag',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      },
      owner.user.id
    );

    const now = new Date();
    const oldDate = new Date(now.getTime() - 100 * 24 * 60 * 60 * 1000);
    const expiredRateKey = `test-ret-expired-${randomUUID()}`;
    const activeRateKey = `test-ret-active-${randomUUID()}`;

    await prisma.rateLimitBucket.createMany({
      data: [
        { key: expiredRateKey, count: 3, resetAt: oldDate },
        { key: activeRateKey, count: 1, resetAt: new Date(now.getTime() + 60_000) },
      ],
    });

    const oldTokenId = randomUUID();
    const freshTokenId = randomUUID();
    await prisma.refreshToken.createMany({
      data: [
        {
          id: oldTokenId,
          userId: owner.user.id,
          orgId: owner.organization.id,
          tokenHash: `old_${randomUUID()}`,
          familyId: randomUUID(),
          expiresAt: oldDate,
        },
        {
          id: freshTokenId,
          userId: owner.user.id,
          orgId: owner.organization.id,
          tokenHash: `fresh_${randomUUID()}`,
          familyId: randomUUID(),
          expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        },
      ],
    });

    const oldTelemetryId = randomUUID();
    const freshTelemetryId = randomUUID();
    await prisma.telemetrySample.createMany({
      data: [
        {
          id: oldTelemetryId,
          environmentId: env.id,
          flagId: flag.id,
          metricName: 'error_rate',
          value: 0.01,
          sampleSize: 20,
          windowStart: new Date(oldDate.getTime() - 60_000),
          windowEnd: oldDate,
        },
        {
          id: freshTelemetryId,
          environmentId: env.id,
          flagId: flag.id,
          metricName: 'error_rate',
          value: 0.01,
          sampleSize: 20,
          windowStart: new Date(now.getTime() - 60_000),
          windowEnd: now,
        },
      ],
    });

    const oldBatchId = randomUUID();
    await prisma.analyticsIngestionBatch.create({
      data: {
        id: oldBatchId,
        environmentId: env.id,
        batchId: `old-batch-${randomUUID()}`,
        acceptedCount: 5,
        ignoredCount: 0,
        createdAt: oldDate,
      },
    });

    await prisma.evaluationCount.create({
      data: {
        flagId: flag.id,
        environmentId: env.id,
        variantKey: 'false',
        reasonKind: 'OFF',
        hourBucket: oldDate,
        count: 10n,
      },
    });

    const auditCountBefore = await prisma.auditLog.count({ where: { orgId: owner.organization.id } });
    expect(auditCountBefore).toBeGreaterThan(0);

    const summary = await runRetentionCleanup({ now, batchSize: 500 });
    expect(summary.rateLimitBucketsDeleted).toBeGreaterThanOrEqual(1);
    expect(summary.refreshTokensDeleted).toBeGreaterThanOrEqual(1);
    expect(summary.telemetrySamplesDeleted).toBeGreaterThanOrEqual(1);
    expect(summary.analyticsBatchesDeleted).toBeGreaterThanOrEqual(1);
    expect(summary.evaluationCountsDeleted).toBeGreaterThanOrEqual(1);

    expect(await prisma.rateLimitBucket.findUnique({ where: { key: expiredRateKey } })).toBeNull();
    expect(await prisma.rateLimitBucket.findUnique({ where: { key: activeRateKey } })).not.toBeNull();
    expect(await prisma.refreshToken.findUnique({ where: { id: oldTokenId } })).toBeNull();
    expect(await prisma.refreshToken.findUnique({ where: { id: freshTokenId } })).not.toBeNull();
    expect(await prisma.telemetrySample.findUnique({ where: { id: oldTelemetryId } })).toBeNull();
    expect(await prisma.telemetrySample.findUnique({ where: { id: freshTelemetryId } })).not.toBeNull();
    expect(await prisma.analyticsIngestionBatch.findUnique({ where: { id: oldBatchId } })).toBeNull();

    // Immutable audit logs remain completely untouched
    expect(await prisma.auditLog.count({ where: { orgId: owner.organization.id } })).toBe(auditCountBefore);

    // Check constraint rejects invalid membership role at DB level
    await expect(
      prisma.$executeRaw`
        INSERT INTO memberships (id, user_id, org_id, role)
        VALUES (${randomUUID()}::uuid, ${owner.user.id}::uuid, ${owner.organization.id}::uuid, 'superuser')
      `
    ).rejects.toThrow();

    await prisma.rateLimitBucket.deleteMany({ where: { key: activeRateKey } });
  });
});
