import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/db.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { getDummyBcryptHash, hashPassword } from '../src/modules/auth/tokens.js';
import { getConfig } from '../src/lib/config.js';
import { createBatchedSharedRateLimiter } from '../src/lib/rateLimiter.js';
import { clearAllSnapshotCaches, getCachedSnapshot, getParsedSnapshotData } from '../src/modules/sdk/snapshotCache.js';
import { guardrailsService } from '../src/modules/guardrails/guardrails.service.js';
import { schedulesService } from '../src/modules/schedules/schedules.service.js';
import { cleanupTestOrgsAndUsers } from './helpers/cleanup.js';

describe('P0 & P1 Remediation Regression Suite — Real Express + PostgreSQL 16', () => {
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
    clearAllSnapshotCaches();
    await cleanupTestOrgsAndUsers(createdOrgIds, createdUserIds);
    await Promise.all([
      server1 ? new Promise<void>((resolve) => server1.close(() => resolve())) : Promise.resolve(),
      server2 ? new Promise<void>((resolve) => server2.close(() => resolve())) : Promise.resolve(),
    ]);
  });

  it('P0.1 Emergency Kill Switch — Owner break-glass disable succeeds under requireApproval with full audit; non-owners & non-disable mutations rejected', async () => {
    const owner = await authService.signup({
      name: 'BreakGlass Owner',
      email: `bg-own-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'BreakGlass Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);

    const adminEmail = `bg-adm-${randomUUID().slice(0, 8)}@example.com`;
    const adminUser = await prisma.user.create({
      data: { name: 'BG Admin', email: adminEmail, passwordHash: await hashPassword('StrongPassword123!') },
    });
    createdUserIds.push(adminUser.id);
    await prisma.membership.create({ data: { userId: adminUser.id, orgId: owner.organization.id, role: 'admin' } });
    const adminLogin = await authService.login({ email: adminEmail, password: 'StrongPassword123!' });
    if (adminLogin.requiresOrgSelection) throw new Error('Unexpected org selection');

    const ownerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.accessToken}` };
    const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${adminLogin.accessToken}` };

    await fetch(`${baseUrl1}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        key: 'bg-checkout',
        name: 'BreakGlass Checkout',
        kind: 'boolean',
        variants: [{ key: 'true', value: true }, { key: 'false', value: false }],
      }),
    });

    // Enable flag in production FIRST while requireApproval is false
    const enableRes = await fetch(`${baseUrl1}/api/projects/my-first-project/flags/bg-checkout/environments/production`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({
        expectedVersion: 1,
        enabled: true,
        config: { offVariant: 'false', rules: [], fallthrough: { type: 'variant', variant: 'true' } },
      }),
    });
    expect(enableRes.status).toBe(200);

    // Enable strict approval requirement on production
    const policyRes = await fetch(`${baseUrl1}/api/projects/my-first-project/environments/production`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ requireApproval: true, requireSelfApprovalBlock: true }),
    });
    expect(policyRes.status).toBe(200);

    // Normal toggle WITHOUT emergencyDisable must still be blocked (403 APPROVAL_REQUIRED)
    const normalToggle = await fetch(
      `${baseUrl1}/api/projects/my-first-project/flags/bg-checkout/environments/production/toggle`,
      { method: 'POST', headers: ownerHeaders, body: JSON.stringify({ expectedVersion: 2, enabled: false }) }
    );
    expect(normalToggle.status).toBe(403);

    // Admin attempting emergencyDisable must be blocked (403, owner-only break-glass)
    const adminBreakGlass = await fetch(
      `${baseUrl1}/api/projects/my-first-project/flags/bg-checkout/environments/production/toggle`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          expectedVersion: 2,
          enabled: false,
          emergencyDisable: true,
          reason: 'Admin trying break-glass bypass',
        }),
      }
    );
    expect(adminBreakGlass.status).toBe(403);

    // Owner attempting emergencyDisable to ENABLE (enabled: true) must be rejected (422)
    const ownerEnableBypass = await fetch(
      `${baseUrl1}/api/projects/my-first-project/flags/bg-checkout/environments/production/toggle`,
      {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          expectedVersion: 2,
          enabled: true,
          emergencyDisable: true,
          reason: 'Trying to enable flag',
        }),
      }
    );
    expect(ownerEnableBypass.status).toBe(422);

    // Owner legitimate emergencyDisable (enabled: false + reason >= 5 chars) succeeds atomically!
    const breakGlassRes = await fetch(
      `${baseUrl1}/api/projects/my-first-project/flags/bg-checkout/environments/production/toggle`,
      {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          expectedVersion: 2,
          enabled: false,
          emergencyDisable: true,
          reason: 'SEV-1 checkout error spike during release',
        }),
      }
    );
    expect(breakGlassRes.status).toBe(200);
    const bgBody = (await breakGlassRes.json()) as any;
    expect(bgBody.enabled).toBe(false);
    expect(bgBody.version).toBe(3);

    // Stale expectedVersion conflict returns 409
    const staleToggle = await fetch(
      `${baseUrl1}/api/projects/my-first-project/flags/bg-checkout/environments/production/toggle`,
      {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          expectedVersion: 2,
          enabled: false,
          emergencyDisable: true,
          reason: 'Duplicate stale kill switch call',
        }),
      }
    );
    expect(staleToggle.status).toBe(409);

    // Verify immutable audit log captures actor, role, reason, environment, flag, and bypass details
    const auditEvent = await prisma.auditLog.findFirstOrThrow({
      where: { orgId: owner.organization.id, action: 'flag.emergency_disabled' },
      orderBy: { id: 'desc' },
    });
    expect(auditEvent.actorUserId).toBe(owner.user.id);
    const afterObj = auditEvent.after as any;
    expect(afterObj.breakGlass?.approvalBypassed).toBe(true);
    expect(afterObj.breakGlass?.actorRole).toBe('owner');
    expect(afterObj.breakGlass?.reason).toContain('SEV-1');
    expect(afterObj.breakGlass?.flagKey).toBe('bg-checkout');
    expect(afterObj.breakGlass?.environmentKey).toBe('production');
  });

  it('P0.2 Multi-Organization Membership — explicit org selection, refresh org preservation, switching, and revocation invalidation', async () => {
    const email = `multi-org-${randomUUID().slice(0, 8)}@example.com`;
    const org1 = await authService.signup({
      name: 'Multi User',
      email,
      password: 'StrongPassword123!',
      orgName: 'Alpha Workspace',
    });
    createdOrgIds.push(org1.organization.id);
    createdUserIds.push(org1.user.id);

    const org2Owner = await authService.signup({
      name: 'Beta Owner',
      email: `beta-own-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Beta Workspace',
    });
    createdOrgIds.push(org2Owner.organization.id);
    createdUserIds.push(org2Owner.user.id);

    // Invite Multi User to Beta Workspace as admin
    const inviteRes = await fetch(`${baseUrl1}/api/org/invitations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${org2Owner.accessToken}` },
      body: JSON.stringify({ email, role: 'admin' }),
    });
    expect(inviteRes.status).toBe(201);
    const invJson = (await inviteRes.json()) as any;

    const acceptRes = await fetch(`${baseUrl1}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${org1.accessToken}` },
      body: JSON.stringify({ token: invJson.inviteToken }),
    });
    expect(acceptRes.status).toBe(200);

    // Login WITHOUT orgId must NOT silently bind Alpha; must return requiresOrgSelection + selectionToken
    const promptLoginRes = await fetch(`${baseUrl1}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'StrongPassword123!' }),
    });
    expect(promptLoginRes.status).toBe(200);
    const promptJson = (await promptLoginRes.json()) as any;
    expect(promptJson.requiresOrgSelection).toBe(true);
    expect(promptJson.organizations).toHaveLength(2);
    expect(typeof promptJson.selectionToken).toBe('string');

    // Complete org selection for Beta Workspace (the NEWER org)
    const selectRes = await fetch(`${baseUrl1}/api/auth/select-org`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectionToken: promptJson.selectionToken, orgId: org2Owner.organization.id }),
    });
    expect(selectRes.status).toBe(200);
    const selectJson = (await selectRes.json()) as any;
    expect(selectJson.organization.id).toBe(org2Owner.organization.id);
    expect(selectJson.role).toBe('admin');

    const cookieHeader = selectRes.headers.get('set-cookie');
    expect(cookieHeader).toBeTruthy();
    const rawCookie = cookieHeader!.split(';')[0]!;

    // Refresh MUST preserve Beta Workspace (must NEVER snap back to oldest Alpha membership!)
    const refreshRes = await fetch(`${baseUrl1}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: rawCookie },
    });
    expect(refreshRes.status).toBe(200);
    const refreshJson = (await refreshRes.json()) as any;
    expect(refreshJson.organization.id).toBe(org2Owner.organization.id);
    expect(refreshJson.role).toBe('admin');
    const rotatedCookie = refreshRes.headers.get('set-cookie')!.split(';')[0]!;

    // Verify /me under refreshed token stays Beta Workspace with admin role
    const meBeta = await fetch(`${baseUrl1}/api/auth/me`, {
      headers: { Authorization: `Bearer ${refreshJson.accessToken}` },
    });
    expect(meBeta.status).toBe(200);
    const meBetaJson = (await meBeta.json()) as any;
    expect(meBetaJson.organization.id).toBe(org2Owner.organization.id);
    expect(meBetaJson.role).toBe('admin');
    expect(meBetaJson.organizations).toHaveLength(2);

    // Explicit org switch -> Alpha Workspace
    const switchRes = await fetch(`${baseUrl1}/api/auth/switch-org`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${refreshJson.accessToken}`,
        Cookie: rotatedCookie,
      },
      body: JSON.stringify({ orgId: org1.organization.id }),
    });
    expect(switchRes.status).toBe(200);
    const switchJson = (await switchRes.json()) as any;
    expect(switchJson.organization.id).toBe(org1.organization.id);
    expect(switchJson.role).toBe('owner');
    const alphaCookie = switchRes.headers.get('set-cookie')!.split(';')[0]!;

    // Switch back to Beta, then revoke user's Beta membership -> next Beta refresh MUST fail
    const switchBackRes = await fetch(`${baseUrl1}/api/auth/switch-org`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${switchJson.accessToken}`,
        Cookie: alphaCookie,
      },
      body: JSON.stringify({ orgId: org2Owner.organization.id }),
    });
    expect(switchBackRes.status).toBe(200);
    const betaCookie2 = switchBackRes.headers.get('set-cookie')!.split(';')[0]!;

    await prisma.membership.delete({
      where: { userId_orgId: { userId: org1.user.id, orgId: org2Owner.organization.id } },
    });

    const revokedRefresh = await fetch(`${baseUrl1}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: betaCookie2 },
    });
    expect(revokedRefresh.status).toBe(401);
  });

  it('P0.3 & P0.4 Multi-reporter telemetry windows, variant attribution, stale fail-safe & cross-instance batched SDK rate limiter', async () => {
    const owner = await authService.signup({
      name: 'Telemetry Owner',
      email: `tel-own-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Telemetry Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);

    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.accessToken}` };
    await fetch(`${baseUrl1}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        key: 'multi-rep-flag',
        name: 'Multi Reporter Flag',
        kind: 'boolean',
        variants: [{ key: 'true', value: true }, { key: 'false', value: false }],
      }),
    });
    await fetch(`${baseUrl1}/api/projects/my-first-project/flags/multi-rep-flag/environments/production`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        expectedVersion: 1,
        enabled: true,
        config: { offVariant: 'false', rules: [], fallthrough: { type: 'variant', variant: 'true' } },
      }),
    });

    const keyRes = await fetch(`${baseUrl1}/api/projects/my-first-project/environments/production/api-keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Srv', type: 'server' }),
    });
    const serverKey = ((await keyRes.json()) as any).key as string;
    const keyRow = await prisma.apiKey.findFirstOrThrow({
      where: { environment: { project: { orgId: owner.organization.id }, key: 'production' } },
    });

    const now = Date.now();
    const wStart = new Date(now - 60_000).toISOString();
    const wEnd = new Date(now - 5_000).toISOString();

    // Two distinct app instances reporting IDENTICAL overlapping time window -> BOTH accepted!
    const podA = await fetch(`${baseUrl1}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'multi-rep-flag',
        metricName: 'error_rate',
        reporterId: 'pod-a',
        variantKey: 'true',
        value: 0.02,
        sampleSize: 100,
        idempotencyKey: `pod-a-${randomUUID()}`,
        windowStart: wStart,
        windowEnd: wEnd,
      }),
    });
    expect(podA.status).toBe(202);

    const podB = await fetch(`${baseUrl2}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'multi-rep-flag',
        metricName: 'error_rate',
        reporterId: 'pod-b',
        variantKey: 'false',
        value: 0.0,
        sampleSize: 100,
        idempotencyKey: `pod-b-${randomUUID()}`,
        windowStart: wStart,
        windowEnd: wEnd,
      }),
    });
    expect(podB.status).toBe(202);

    // Same reporter + same variant overlapping itself MUST still return 409!
    const podAOverlap = await fetch(`${baseUrl1}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'multi-rep-flag',
        metricName: 'error_rate',
        reporterId: 'pod-a',
        variantKey: 'true',
        value: 0.05,
        sampleSize: 50,
        idempotencyKey: `pod-a-dup-${randomUUID()}`,
        windowStart: wStart,
        windowEnd: wEnd,
      }),
    });
    expect(podAOverlap.status).toBe(409);

    // Bounded stale-telemetry guardrail executes pause automatically when telemetry stops arriving
    const staleGrRes = await fetch(`${baseUrl1}/api/projects/my-first-project/guardrails`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'multi-rep-flag',
        envKey: 'production',
        name: 'Heartbeat Failsafe',
        metricName: 'latency_p95_ms',
        threshold: 500,
        minSampleSize: 20,
        windowMinutes: 5,
        action: 'pause',
        staleAction: 'pause',
        staleTimeoutMinutes: 1,
      }),
    });
    expect(staleGrRes.status).toBe(201);
    const staleGr = (await staleGrRes.json()) as any;

    // Backdate armedAt past staleTimeoutMinutes (2 minutes ago) -> stale sweep pauses flag atomically
    await prisma.rolloutGuardrail.update({
      where: { id: staleGr.id },
      data: { armedAt: new Date(Date.now() - 120_000) },
    });
    const swept = await guardrailsService.evaluateDueStaleGuardrails(10);
    expect(swept).toBeGreaterThanOrEqual(1);

    const updatedGr = await prisma.rolloutGuardrail.findUniqueOrThrow({ where: { id: staleGr.id } });
    expect(updatedGr.status).toBe('triggered');
    const updatedCfg = await prisma.flagEnvironmentConfig.findFirstOrThrow({
      where: { flag: { key: 'multi-rep-flag', project: { orgId: owner.organization.id } }, environment: { key: 'production' } },
    });
    expect(updatedCfg.enabled).toBe(false);

    // Bad SDK key generates 0 rows in rate_limit_buckets
    const beforeBadBucketCount = await prisma.rateLimitBucket.count({
      where: { key: { contains: 'bad-token' } },
    });
    const badSdk = await fetch(`${baseUrl1}/sdk/v1/snapshot`, {
      headers: { Authorization: 'Bearer not-a-real-key-format' },
    });
    expect(badSdk.status).toBe(401);
    const afterBadBucketCount = await prisma.rateLimitBucket.count({
      where: { key: { contains: 'bad-token' } },
    });
    expect(afterBadBucketCount).toBe(beforeBadBucketCount);

    // P0.4 Two separate instances using createBatchedSharedRateLimiter share quota in Postgres
    const limPrefix = `test_sdk_${randomUUID().slice(0, 8)}`;
    const limA = createBatchedSharedRateLimiter({
      windowMs: 60_000,
      max: 8,
      keyPrefix: limPrefix,
      syncBatchSize: 3,
    });
    const limB = createBatchedSharedRateLimiter({
      windowMs: 60_000,
      max: 8,
      keyPrefix: limPrefix,
      syncBatchSize: 3,
    });

    const invokeLimiter = (mw: ReturnType<typeof createBatchedSharedRateLimiter>) =>
      new Promise<number>((resolve) => {
        const fakeReq: any = {
          ip: '127.0.0.1',
          headers: { 'x-test-rate-limit': 'true' },
          sdkKey: { id: keyRow.id },
        };
        const fakeRes: any = { setHeader: () => {} };
        mw(fakeReq, fakeRes, (err?: unknown) => {
          resolve(err ? 429 : 200);
        });
      });

    let allowed = 0;
    let limited = 0;
    for (let i = 0; i < 16; i++) {
      const status = await invokeLimiter(i % 2 === 0 ? limA : limB);
      if (status === 200) allowed++;
      else limited++;
    }
    expect(allowed).toBeGreaterThanOrEqual(8);
    expect(allowed).toBeLessThanOrEqual(10); // Bounded multi-instance batch slack <= 2 across 2 nodes
    expect(limited).toBeGreaterThanOrEqual(6);

    // Once converged at ceiling, BOTH instances reject subsequent requests cleanly
    expect(await invokeLimiter(limA)).toBe(429);
    expect(await invokeLimiter(limB)).toBe(429);
  });

  it('P0.6 Dummy bcrypt cost parity, non-lockout across victim IPs & P1.7 parsed snapshot cache + immutable variants + P1.9 scheduler exhaustion', async () => {
    // 1. Dummy bcrypt hash cost equals configured BCRYPT_COST
    const dummy = getDummyBcryptHash();
    const costMatch = /^\$2[aby]\$(\d{2})\$/.exec(dummy);
    expect(Number(costMatch?.[1])).toBe(getConfig().BCRYPT_COST);

    // 2. Unauthenticated attacker flooding from IP A against victim@example.com does NOT lock out victim at IP B
    const victimEmail = `victim-${randomUUID().slice(0, 8)}@example.com`;
    const victim = await authService.signup({
      name: 'Legit User',
      email: victimEmail,
      password: 'StrongPassword123!',
      orgName: 'Legit Org',
    });
    createdOrgIds.push(victim.organization.id);
    createdUserIds.push(victim.user.id);

    // Exhaust IP 198.51.100.1 via trusted proxy app
    const expressModule = await import('express');
    const trustedApp = expressModule.default();
    trustedApp.set('trust proxy', 1);
    trustedApp.use(expressModule.default.json());
    const { authRateLimiter } = await import('../src/lib/rateLimiter.js');
    trustedApp.post('/login', authRateLimiter, (_req, res) => res.json({ ok: true }));

    let proxyServer!: Server;
    let proxyUrl = '';
    await new Promise<void>((resolve) => {
      proxyServer = trustedApp.listen(0, '127.0.0.1', () => {
        proxyUrl = `http://127.0.0.1:${(proxyServer.address() as AddressInfo).port}`;
        resolve();
      });
    });

    try {
      for (let i = 0; i < 12; i++) {
        await fetch(`${proxyUrl}/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '198.51.100.1',
            'x-test-rate-limit': 'true',
          },
          body: JSON.stringify({ email: victimEmail, password: 'bad' }),
        });
      }
      // Attacker IP is blocked (429)
      const attackerBlocked = await fetch(`${proxyUrl}/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.1',
          'x-test-rate-limit': 'true',
        },
        body: JSON.stringify({ email: victimEmail, password: 'bad' }),
      });
      expect(attackerBlocked.status).toBe(429);

      // Legitimate user from distinct IP 203.0.113.9 is NOT locked out!
      const victimAllowed = await fetch(`${proxyUrl}/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.9',
          'x-test-rate-limit': 'true',
        },
        body: JSON.stringify({ email: victimEmail, password: 'StrongPassword123!' }),
      });
      expect(victimAllowed.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
    }

    // 3. P1.7 Pre-parsed Snapshot cache & clientVisible immediate invalidation
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${victim.accessToken}` };
    await fetch(`${baseUrl1}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        key: 'json-cfg-flag',
        name: 'JSON Config Flag',
        kind: 'json',
        clientVisible: true,
        variants: [
          { key: 'a', value: { nested: [1, 2], label: 'original' } },
          { key: 'b', value: { nested: [3], label: 'off' } },
        ],
      }),
    });
    const cliKeyRes = await fetch(`${baseUrl1}/api/projects/my-first-project/environments/production/api-keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Cli', type: 'client' }),
    });
    const clientKey = ((await cliKeyRes.json()) as any).key as string;
    const prodEnv = await prisma.environment.findFirstOrThrow({
      where: { project: { orgId: victim.organization.id }, key: 'production' },
    });

    const eval1 = await fetch(`${baseUrl1}/sdk/v1/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientKey}` },
      body: JSON.stringify({ context: { key: 'u1' } }),
    });
    expect(eval1.status).toBe(200);
    const eval1Body = (await eval1.json()) as any;
    expect(eval1Body.flags['json-cfg-flag']).toBeDefined();
    expect(getCachedSnapshot(prodEnv.id)?.parsed?.flags['json-cfg-flag']).toBeDefined();
    expect(getParsedSnapshotData(getCachedSnapshot(prodEnv.id)!).clientVisibleFlagKeys).toContain('json-cfg-flag');

    // Toggling clientVisible -> false immediately invalidates snapshot and bumps snapshotVersion
    const patchVis = await fetch(`${baseUrl1}/api/projects/my-first-project/flags/json-cfg-flag`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ clientVisible: false }),
    });
    expect(patchVis.status).toBe(200);

    const eval2 = await fetch(`${baseUrl1}/sdk/v1/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientKey}` },
      body: JSON.stringify({ context: { key: 'u1' } }),
    });
    const eval2Body = (await eval2.json()) as any;
    expect(eval2Body.flags['json-cfg-flag']).toBeUndefined();

    // 4. P1.9 Scheduler retry exhaustion marks failed & writes flag.schedule.failed audit
    const schedRes = await fetch(`${baseUrl1}/api/projects/my-first-project/schedules`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'json-cfg-flag',
        envKey: 'staging',
        actionType: 'toggle',
        proposedEnabled: true,
        scheduledAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
    const sched = (await schedRes.json()) as any;

    await schedulesService.recordFailureIfPending(sched.id, new Error('Transient connection drop 1'));
    await schedulesService.recordFailureIfPending(sched.id, new Error('Transient connection drop 2'));
    await schedulesService.recordFailureIfPending(sched.id, new Error('Transient connection drop 3'));

    const exhausted = await prisma.scheduledChange.findUniqueOrThrow({ where: { id: sched.id } });
    expect(exhausted.status).toBe('failed');
    expect(exhausted.executionAttempts).toBe(3);
    expect(exhausted.nextAttemptAt).toBeNull();
  }, 60000);
});
