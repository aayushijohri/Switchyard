import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/db.js';
import { authService } from '../src/modules/auth/auth.service.js';
import {
  clearApiKeyCaches,
  setApiKeyCacheTtlForTest,
} from '../src/modules/apikeys/apikeys.service.js';
import {
  clearAllSnapshotCaches,
  setMaxStaleOutageForTest,
  setSnapshotCacheTtlForTest,
} from '../src/modules/sdk/snapshotCache.js';
import { schedulesService } from '../src/modules/schedules/schedules.service.js';
import { UnauthenticatedError } from '../src/lib/errors.js';
import { cleanupTestOrgsAndUsers } from './helpers/cleanup.js';

describe('Stage 3 Integration — DB Outage Cache, Decoupled Activity, Refresh Grace, Scheduler Backoff, Append-Only Audit, Invites, Limits & Validation', () => {
  let server1: Server;
  let server2: Server;
  let baseUrl1: string;
  let baseUrl2: string;
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;
    const app1 = createApp();
    const app2 = createApp();
    await new Promise<void>((resolve) => {
      server1 = app1.listen(0, '127.0.0.1', () => {
        baseUrl1 = `http://127.0.0.1:${(server1.address() as AddressInfo).port}`;
        resolve();
      });
    });
    await new Promise<void>((resolve) => {
      server2 = app2.listen(0, '127.0.0.1', () => {
        baseUrl2 = `http://127.0.0.1:${(server2.address() as AddressInfo).port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    setApiKeyCacheTtlForTest(null);
    setSnapshotCacheTtlForTest(null);
    setMaxStaleOutageForTest(null);
    clearApiKeyCaches();
    clearAllSnapshotCaches();
    vi.restoreAllMocks();

    await cleanupTestOrgsAndUsers(createdOrgIds, createdUserIds);

    await Promise.all([
      server1 ? new Promise<void>((resolve) => server1.close(() => resolve())) : Promise.resolve(),
      server2 ? new Promise<void>((resolve) => server2.close(() => resolve())) : Promise.resolve(),
    ]);
  });

  it('G & H & M & N. Bounded DB-outage evaluation, decoupled eval activity, clientVisible gating, strict batch validation & cross-instance limits', async () => {
    const owner = await authService.signup({
      name: 'Stage3 Owner',
      email: `s3-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Stage3 Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.accessToken}` };

    // Create 1 client-visible flag + 1 server-only flag (`clientVisible: false`)
    await fetch(`${baseUrl1}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        key: 'public-banner',
        name: 'Public Banner',
        kind: 'boolean',
        clientVisible: true,
        variants: [{ key: 'true', value: true }, { key: 'false', value: false }],
      }),
    });
    await fetch(`${baseUrl1}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        key: 'internal-billing-secret',
        name: 'Internal Billing Secret',
        kind: 'boolean',
        clientVisible: false,
        variants: [{ key: 'true', value: true }, { key: 'false', value: false }],
      }),
    });

    const srvKeyRes = await fetch(`${baseUrl1}/api/projects/my-first-project/environments/production/api-keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Srv Key', type: 'server' }),
    });
    const cliKeyRes = await fetch(`${baseUrl1}/api/projects/my-first-project/environments/production/api-keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Cli Key', type: 'client' }),
    });
    const serverKey = ((await srvKeyRes.json()) as any).key as string;
    const clientKey = ((await cliKeyRes.json()) as any).key as string;

    // Record initial config updatedAt BEFORE evaluations
    const beforeCfg = await prisma.flagEnvironmentConfig.findFirstOrThrow({
      where: { flag: { key: 'public-banner', project: { orgId: owner.organization.id } }, environment: { key: 'production' } },
    });

    // M. Client key MUST NOT see server-only flags via /sdk/v1/evaluate
    const cliEval = await fetch(`${baseUrl1}/sdk/v1/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientKey}` },
      body: JSON.stringify({ context: { key: 'u1' } }),
    });
    expect(cliEval.status).toBe(200);
    const cliEvalJson = (await cliEval.json()) as any;
    expect(cliEvalJson.flags['public-banner']).toBeDefined();
    expect(cliEvalJson.flags['internal-billing-secret']).toBeUndefined();

    // Explicitly requesting hidden flag with client key returns FLAG_NOT_FOUND
    const cliHiddenReq = await fetch(`${baseUrl1}/sdk/v1/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientKey}` },
      body: JSON.stringify({ context: { key: 'u1' }, flags: ['internal-billing-secret'] }),
    });
    expect(((await cliHiddenReq.json()) as any).flags['internal-billing-secret'].reason.error).toBe('FLAG_NOT_FOUND');

    // H. Wait for async eval recording -> FlagEnvironmentConfig.updatedAt MUST NOT change, while flag_evaluation_activity IS updated!
    await new Promise((r) => setTimeout(r, 200));
    const afterCfg = await prisma.flagEnvironmentConfig.findUniqueOrThrow({ where: { id: beforeCfg.id } });
    expect(afterCfg.updatedAt.getTime()).toBe(beforeCfg.updatedAt.getTime());
    const activity = await prisma.flagEvaluationActivity.findUnique({
      where: { flagId_environmentId: { flagId: beforeCfg.flagId, environmentId: beforeCfg.environmentId } },
    });
    expect(activity).not.toBeNull();

    // N. Analytics batch with unknown variantKey MUST reject 422 atomically without recording batch or partial counts
    const badBatchId = `bad-var-${randomUUID().slice(0, 8)}`;
    const badBatchRes = await fetch(`${baseUrl1}/sdk/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        batchId: badBatchId,
        events: [
          { flagKey: 'public-banner', variantKey: 'true', reasonKind: 'FALLTHROUGH', count: 3 },
          { flagKey: 'public-banner', variantKey: 'nonexistent-variant', reasonKind: 'FALLTHROUGH', count: 2 },
        ],
      }),
    });
    expect(badBatchRes.status).toBe(422);
    const savedBadBatch = await prisma.analyticsIngestionBatch.findFirst({ where: { batchId: badBatchId } });
    expect(savedBadBatch).toBeNull();

    // M. X-Forwarded-For spoofing across shared auth limit on two API instances
    const spoofEmail = `xff-${randomUUID().slice(0, 8)}@example.com`;
    let blockedCount = 0;
    for (let i = 0; i < 12; i++) {
      const targetUrl = i % 2 === 0 ? baseUrl1 : baseUrl2;
      const res = await fetch(`${targetUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `10.0.0.${i + 1}`,
          'x-test-rate-limit': 'true',
        },
        body: JSON.stringify({ email: spoofEmail, password: 'WrongPassword1!' }),
      });
      if (res.status === 429) blockedCount++;
    }
    expect(blockedCount).toBeGreaterThanOrEqual(1);

    // G. Set TTL=0 so warm-up refreshes both caches with fresh timestamps right before DB outage simulation
    setApiKeyCacheTtlForTest(0);
    setSnapshotCacheTtlForTest(0);
    setMaxStaleOutageForTest(60000);
    await fetch(`${baseUrl1}/sdk/v1/snapshot`, { headers: { Authorization: `Bearer ${serverKey}` } });
    await fetch(`${baseUrl1}/sdk/v1/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientKey}` },
      body: JSON.stringify({ context: { key: 'u1-warm' } }),
    });

    const apiSpy = vi.spyOn(prisma.apiKey, 'findUnique').mockRejectedValue(new Error('DB connection lost'));
    const envSpy = vi.spyOn(prisma.environment, 'findUnique').mockRejectedValue(new Error('DB connection lost'));

    const outageEval = await fetch(`${baseUrl1}/sdk/v1/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientKey}` },
      body: JSON.stringify({ context: { key: 'outage-user' } }),
    });
    expect(outageEval.status).toBe(200);
    const outageJson = (await outageEval.json()) as any;
    expect(outageJson.stale).toBe(true);

    // Expire outage TTL -> must fail closed (503) rather than serving stale indefinitely!
    setMaxStaleOutageForTest(0);
    const expiredOutageEval = await fetch(`${baseUrl1}/sdk/v1/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientKey}` },
      body: JSON.stringify({ context: { key: 'outage-user' } }),
    });
    expect(expiredOutageEval.status).toBe(503);

    apiSpy.mockRestore();
    envSpy.mockRestore();
  }, 60000);

  it('I & J & K & L & O. Refresh expiry replay, scheduler exponential backoff, append-only audit role, invitations & 72-byte signup guard', async () => {
    const owner = await authService.signup({
      name: 'Inviter Owner',
      email: `inv-own-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Inviter Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);
    const ownerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.accessToken}` };

    // I. Replay of an older token past the 10s grace window revokes the whole token family
    const rotated = await authService.refresh(owner.refreshToken);
    await prisma.refreshToken.updateMany({
      where: { userId: owner.user.id, revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - 30_000) },
    });
    await expect(authService.refresh(owner.refreshToken)).rejects.toThrow(UnauthenticatedError);
    await expect(authService.refresh(rotated.refreshToken)).rejects.toThrow(UnauthenticatedError);

    // K. DB-enforced append-only audit_logs as runtime role `switchyard_app` (INSERT allowed, UPDATE/DELETE blocked)
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE switchyard_app`);
      await tx.$executeRaw`
        INSERT INTO audit_logs (org_id, actor_user_id, action, entity_type, entity_id, comment)
        VALUES (${owner.organization.id}::uuid, ${owner.user.id}::uuid, 'audit.role_check', 'organization', ${owner.organization.id}, 'insert ok');
      `;
    });

    const existingAudit = await prisma.auditLog.findFirstOrThrow({
      where: { orgId: owner.organization.id },
    });
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE switchyard_app`);
        await tx.$executeRaw`UPDATE audit_logs SET comment = 'tampered' WHERE id = ${existingAudit.id};`;
      })
    ).rejects.toThrow();

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE switchyard_app`);
        await tx.$executeRaw`DELETE FROM audit_logs WHERE id = ${existingAudit.id};`;
      })
    ).rejects.toThrow();

    // J. Scheduler transient retry persists nextAttemptAt in the future so immediate second run skips until due
    const flag = await fetch(`${baseUrl1}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        key: 'sched-backoff-flag',
        name: 'Sched Backoff Flag',
        kind: 'boolean',
        variants: [{ key: 'true', value: true }, { key: 'false', value: false }],
      }),
    });
    expect(flag.status).toBe(201);
    const sched = (await (
      await fetch(`${baseUrl1}/api/projects/my-first-project/schedules`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          flagKey: 'sched-backoff-flag',
          envKey: 'staging',
          actionType: 'toggle',
          proposedEnabled: true,
          scheduledAt: new Date(Date.now() + 60_000).toISOString(),
        }),
      })
    ).json()) as any;
    await schedulesService.recordFailureIfPending(sched.id, new Error('ECONNRESET transient DB timeout'));
    const backedOff = await prisma.scheduledChange.findUniqueOrThrow({ where: { id: sched.id } });
    expect(backedOff.status).toBe('pending');
    expect(backedOff.executionAttempts).toBe(1);
    expect(backedOff.nextAttemptAt).not.toBeNull();
    expect(backedOff.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());

    // L. Organization invitation create -> signup/accept -> audit
    const invitedEmail = `invited-${randomUUID().slice(0, 8)}@example.com`;
    const invRes = await fetch(`${baseUrl1}/api/org/invitations`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ email: invitedEmail, role: 'editor' }),
    });
    expect(invRes.status).toBe(201);
    const invData = (await invRes.json()) as any;

    const invitedSignup = await fetch(`${baseUrl1}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Invited Member',
        email: invitedEmail,
        password: 'StrongPassword123!',
        orgName: 'Ignored',
        inviteToken: invData.inviteToken,
      }),
    });
    expect(invitedSignup.status).toBe(201);
    const invUserJson = (await invitedSignup.json()) as any;
    createdUserIds.push(invUserJson.user.id);
    expect(invUserJson.organization.id).toBe(owner.organization.id);

    // O. > 72-byte password on HTTP /signup fails cleanly with 422
    const longPwRes = await fetch(`${baseUrl1}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Long Pw',
        email: `pw73-${randomUUID().slice(0, 8)}@example.com`,
        password: 'p'.repeat(73),
        orgName: 'Pw73 Org',
      }),
    });
    expect(longPwRes.status).toBe(422);
  }, 30000);
});
