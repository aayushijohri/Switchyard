import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/db.js';
import { cleanupTestOrgsAndUsers } from './helpers/cleanup.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { hashPassword } from '../src/modules/auth/tokens.js';
import { schedulesService } from '../src/modules/schedules/schedules.service.js';
import { guardrailsService, buildLatencyHistogram } from '../src/modules/guardrails/guardrails.service.js';

describe('Stage 2 Integration — Approval Enforcement, Guardrail Rollback & Re-arm Boundary, Schedule Kill-Switch Conflicts', () => {
  let server: Server;
  let baseUrl: string;
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await cleanupTestOrgsAndUsers(createdOrgIds, createdUserIds);
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  async function createMemberWithRole(orgId: string, role: 'admin' | 'editor' | 'viewer') {
    const email = `${role}-${randomUUID().slice(0, 8)}@example.com`;
    const user = await prisma.user.create({
      data: {
        name: `Role ${role}`,
        email,
        passwordHash: await hashPassword('StrongPassword123!'),
      },
    });
    createdUserIds.push(user.id);
    await prisma.membership.create({
      data: { userId: user.id, orgId, role },
    });
    const login = await authService.login({ email, password: 'StrongPassword123!', orgId });
    if (login.requiresOrgSelection) {
      throw new Error('Unexpected multi-org selection');
    }
    return {
      user,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.accessToken}` },
    };
  }

  it('A. Centralized approval enforcement across Owner, Admin, Editor, Viewer on every production mutation path + stale approval check', async () => {
    const owner = await authService.signup({
      name: 'Org Owner',
      email: `owner-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Governance Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);

    const ownerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.accessToken}` };
    const admin = await createMemberWithRole(owner.organization.id, 'admin');
    const editor = await createMemberWithRole(owner.organization.id, 'editor');
    const viewer = await createMemberWithRole(owner.organization.id, 'viewer');

    // Create flag + segment + reference segment in production BEFORE enabling requireApproval
    await fetch(`${baseUrl}/api/projects/my-first-project/segments`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        key: 'prod-vip',
        name: 'Prod VIP',
        includedKeys: ['u1'],
        excludedKeys: [],
        rules: [],
      }),
    });

    await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        key: 'gov-flag',
        name: 'Governed Flag',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      }),
    });

    await fetch(`${baseUrl}/api/projects/my-first-project/flags/gov-flag/environments/production`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({
        expectedVersion: 1,
        enabled: true,
        config: {
          offVariant: 'false',
          rules: [
            {
              id: 'r1',
              enabled: true,
              clauses: [{ attribute: 'seg', operator: 'segmentMatch', values: ['prod-vip'] }],
              serve: { type: 'variant', variant: 'true' },
            },
          ],
          fallthrough: { type: 'variant', variant: 'false' },
        },
      }),
    });

    // Enable production requireApproval = true
    const policyRes = await fetch(`${baseUrl}/api/projects/my-first-project/environments/production`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ requireApproval: true, requireSelfApprovalBlock: true }),
    });
    expect(policyRes.status).toBe(200);

    // 1. Viewer blocked from all writes (403)
    const viewerToggle = await fetch(
      `${baseUrl}/api/projects/my-first-project/flags/gov-flag/environments/production/toggle`,
      { method: 'POST', headers: viewer.headers, body: JSON.stringify({ expectedVersion: 2, enabled: false }) }
    );
    expect(viewerToggle.status).toBe(403);

    // 2. Editor blocked from direct config, toggle, restore, variants, archive, referenced segment, schedule, and production API key creation!
    const editorPaths = [
      fetch(`${baseUrl}/api/projects/my-first-project/flags/gov-flag/environments/production`, {
        method: 'PUT',
        headers: editor.headers,
        body: JSON.stringify({
          expectedVersion: 2,
          enabled: false,
          config: { offVariant: 'false', rules: [], fallthrough: { type: 'variant', variant: 'false' } },
        }),
      }),
      fetch(`${baseUrl}/api/projects/my-first-project/flags/gov-flag/environments/production/toggle`, {
        method: 'POST',
        headers: editor.headers,
        body: JSON.stringify({ expectedVersion: 2, enabled: false }),
      }),
      fetch(`${baseUrl}/api/projects/my-first-project/flags/gov-flag/environments/production/restore`, {
        method: 'POST',
        headers: editor.headers,
        body: JSON.stringify({ expectedVersion: 2, fromVersion: 1 }),
      }),
      fetch(`${baseUrl}/api/projects/my-first-project/flags/gov-flag`, {
        method: 'PATCH',
        headers: editor.headers,
        body: JSON.stringify({ archived: true }),
      }),
      fetch(`${baseUrl}/api/projects/my-first-project/segments/prod-vip`, {
        method: 'PATCH',
        headers: editor.headers,
        body: JSON.stringify({ expectedVersion: 1, includedKeys: ['u1', 'u2'] }),
      }),
      fetch(`${baseUrl}/api/projects/my-first-project/environments/production/api-keys`, {
        method: 'POST',
        headers: editor.headers,
        body: JSON.stringify({ name: 'Bypass Key', type: 'server' }),
      }),
      fetch(`${baseUrl}/api/projects/my-first-project/schedules`, {
        method: 'POST',
        headers: editor.headers,
        body: JSON.stringify({
          flagKey: 'gov-flag',
          envKey: 'production',
          actionType: 'toggle',
          proposedEnabled: false,
          scheduledAt: new Date(Date.now() + 60000).toISOString(),
        }),
      }),
    ];
    const editorResults = await Promise.all(editorPaths);
    for (const r of editorResults) {
      expect(r.status).toBe(403);
    }

    // 3. Owner & Admin retain exemption for production API key & referenced segment management,
    //    while Owner cannot delete protected production environment when it has keys
    const adminKeyRes = await fetch(`${baseUrl}/api/projects/my-first-project/environments/production/api-keys`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({ name: 'Admin Key', type: 'server' }),
    });
    expect(adminKeyRes.status).toBe(201);
    const adminKeyJson = (await adminKeyRes.json()) as any;

    // Editor cannot revoke production key either
    const editorRevokeRes = await fetch(
      `${baseUrl}/api/projects/my-first-project/environments/production/api-keys/${adminKeyJson.id}/revoke`,
      { method: 'POST', headers: editor.headers }
    );
    expect(editorRevokeRes.status).toBe(403);

    // Owner/Admin segment update works
    const adminSegRes = await fetch(`${baseUrl}/api/projects/my-first-project/segments/prod-vip`, {
      method: 'PATCH',
      headers: admin.headers,
      body: JSON.stringify({ expectedVersion: 1, includedKeys: ['u1', 'u2'] }),
    });
    expect(adminSegRes.status).toBe(200);

    // 4. Stale approval cannot authorize a newer configuration version
    const app1 = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/approvals`, {
        method: 'POST',
        headers: editor.headers,
        body: JSON.stringify({
          flagKey: 'gov-flag',
          envKey: 'production',
          baseVersion: 2,
          proposedEnabled: false,
          proposedConfig: { offVariant: 'false', rules: [], fallthrough: { type: 'variant', variant: 'false' } },
          comment: 'Approval A',
        }),
      })
    ).json()) as any;
    const app2 = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/approvals`, {
        method: 'POST',
        headers: editor.headers,
        body: JSON.stringify({
          flagKey: 'gov-flag',
          envKey: 'production',
          baseVersion: 2,
          proposedEnabled: true,
          proposedConfig: { offVariant: 'false', rules: [], fallthrough: { type: 'variant', variant: 'true' } },
          comment: 'Approval B',
        }),
      })
    ).json()) as any;

    const okApprove = await fetch(`${baseUrl}/api/projects/my-first-project/approvals/${app1.id}/approve`, {
      method: 'POST',
      headers: admin.headers,
      body: JSON.stringify({}),
    });
    expect(okApprove.status).toBe(200);

    // Approving stale app2 (targets v2, current is now v3) MUST return 409 VERSION_CONFLICT
    const staleApprove = await fetch(`${baseUrl}/api/projects/my-first-project/approvals/${app2.id}/approve`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({}),
    });
    expect(staleApprove.status).toBe(409);

    // Delete environment with keys returns controlled 409 Conflict instead of 500
    const delEnv = await fetch(`${baseUrl}/api/projects/my-first-project/environments/production`, {
      method: 'DELETE',
      headers: ownerHeaders,
    });
    expect(delEnv.status).toBe(409);
  }, 30000);

  it('B & D. Guardrail safe rollback target, persisted re-arm boundary, late-data & alpha rejection, and schedule kill-switch conflict', async () => {
    const owner = await authService.signup({
      name: 'Guard Owner',
      email: `g-owner-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Safety Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.accessToken}` };

    for (const key of ['rb-safe', 'rb-unsafe', 'sched-ks']) {
      await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          key,
          name: key,
          kind: 'boolean',
          variants: [
            { key: 'true', value: true },
            { key: 'false', value: false },
          ],
        }),
      });
    }

    const serverKey = (
      (await (
        await fetch(`${baseUrl}/api/projects/my-first-project/environments/production/api-keys`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ name: 'Safety Server Key', type: 'server' }),
        })
      ).json()) as any
    ).key as string;

    // Rollout rb-safe to 80%, set explicit safe rollback target = 20%
    await fetch(`${baseUrl}/api/projects/my-first-project/flags/rb-safe/environments/production`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        expectedVersion: 1,
        enabled: true,
        config: {
          offVariant: 'false',
          rules: [],
          fallthrough: {
            type: 'rollout',
            bucketBy: 'key',
            variations: [
              { variant: 'true', weight: 8000 },
              { variant: 'false', weight: 2000 },
            ],
          },
        },
      }),
    });

    const safeGr = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/guardrails`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          flagKey: 'rb-safe',
          envKey: 'production',
          name: 'Safe 80->20 Rollback',
          metricName: 'error_rate',
          operator: 'gt',
          threshold: 0.05,
          minSampleSize: 20,
          windowMinutes: 15,
          action: 'rollback',
          rollbackTarget: {
            enabled: true,
            config: {
              offVariant: 'false',
              rules: [],
              fallthrough: {
                type: 'rollout',
                bucketBy: 'key',
                variations: [
                  { variant: 'true', weight: 2000 },
                  { variant: 'false', weight: 8000 },
                ],
              },
            },
          },
        }),
      })
    ).json()) as any;

    const t0 = Date.now();
    // Breach -> rolls back strictly from 80% -> 20%
    const breachRes = (await (
      await fetch(`${baseUrl}/sdk/v1/telemetry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
        body: JSON.stringify({
          flagKey: 'rb-safe',
          metricName: 'error_rate',
          value: 0.3,
          sampleSize: 50,
          idempotencyKey: 'rb-safe-breach-1',
          windowStart: new Date(t0 - 120_000).toISOString(),
          windowEnd: new Date(t0 - 30_000).toISOString(),
        }),
      })
    ).json()) as any;
    expect(breachRes.guardrailsEvaluated[0].outcome).toBe('TRIGGERED');

    const afterRb = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/flags/rb-safe`, { headers })
    ).json()) as any;
    expect(afterRb.environments.production.enabled).toBe(true);
    expect(afterRb.environments.production.config.fallthrough.variations[0].weight).toBe(2000);

    // Re-arm guardrail: persisted rearmedAt boundary MUST ignore old pre-rearm sample!
    await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${safeGr.id}/rearm`, {
      method: 'POST',
      headers,
    });
    const postRearmEval = await guardrailsService.evaluateGuardrail(safeGr.id);
    expect(postRearmEval.outcome).toBe('NO_DATA');
    expect(postRearmEval.triggered).toBe(false);

    // Rollout rb-unsafe to 20%, configure guardrail whose target is 70% -> REFUSE unsafe rollback!
    await fetch(`${baseUrl}/api/projects/my-first-project/flags/rb-unsafe/environments/production`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        expectedVersion: 1,
        enabled: true,
        config: {
          offVariant: 'false',
          rules: [],
          fallthrough: {
            type: 'rollout',
            bucketBy: 'key',
            variations: [
              { variant: 'true', weight: 2000 },
              { variant: 'false', weight: 8000 },
            ],
          },
        },
      }),
    });

    await fetch(`${baseUrl}/api/projects/my-first-project/guardrails`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'rb-unsafe',
        envKey: 'production',
        name: 'Unsafe 20->70 Rollback',
        metricName: 'error_rate',
        operator: 'gt',
        threshold: 0.05,
        minSampleSize: 20,
        windowMinutes: 15,
        action: 'rollback',
        rollbackTarget: {
          enabled: true,
          config: {
            offVariant: 'false',
            rules: [],
            fallthrough: {
              type: 'rollout',
              bucketBy: 'key',
              variations: [
                { variant: 'true', weight: 7000 },
                { variant: 'false', weight: 3000 },
              ],
            },
          },
        },
      }),
    });

    const unsafeRes = (await (
      await fetch(`${baseUrl}/sdk/v1/telemetry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
        body: JSON.stringify({
          flagKey: 'rb-unsafe',
          metricName: 'error_rate',
          value: 0.4,
          sampleSize: 40,
          idempotencyKey: 'rb-unsafe-breach-1',
          windowStart: new Date(t0 - 60_000).toISOString(),
          windowEnd: new Date(t0 - 10_000).toISOString(),
        }),
      })
    ).json()) as any;
    expect(unsafeRes.guardrailsEvaluated[0].outcome).toBe('ROLLBACK_REFUSED');

    const unsafeFlagAfter = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/flags/rb-unsafe`, { headers })
    ).json()) as any;
    expect(unsafeFlagAfter.environments.production.config.fallthrough.variations[0].weight).toBe(2000);

    // Late-arrival telemetry (> 6 hours old) & invalid histogram alpha rejected with 422
    const lateRes = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'rb-safe',
        metricName: 'error_rate',
        value: 0.1,
        sampleSize: 50,
        idempotencyKey: 'too-late-1',
        windowStart: new Date(t0 - 8 * 60 * 60_000).toISOString(),
        windowEnd: new Date(t0 - 7 * 60 * 60_000).toISOString(),
      }),
    });
    expect(lateRes.status).toBe(422);

    const badAlphaRes = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'rb-safe',
        metricName: 'latency_p95_ms',
        value: 100,
        sampleSize: 5,
        histogramBuckets: { ...buildLatencyHistogram([10, 20, 30, 40, 50], 0.02), alpha: 0.8 },
        idempotencyKey: 'bad-alpha-1',
        windowStart: new Date(t0 - 60_000).toISOString(),
        windowEnd: new Date(t0 - 10_000).toISOString(),
      }),
    });
    expect(badAlphaRes.status).toBe(422);

    // Schedule vs Kill-Switch conflict: schedule created at v1 cannot undo manual kill-switch v2!
    const schedRes = await fetch(`${baseUrl}/api/projects/my-first-project/schedules`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'sched-ks',
        envKey: 'staging',
        actionType: 'toggle',
        proposedEnabled: true,
        scheduledAt: new Date(t0 + 60_000).toISOString(),
      }),
    });
    expect(schedRes.status).toBe(201);
    const sched = (await schedRes.json()) as any;
    expect(sched.expectedVersion).toBe(1);

    // Operator hits kill switch (toggles staging to v2 OFF) -> schedule is now stale!
    await fetch(`${baseUrl}/api/projects/my-first-project/flags/sched-ks/environments/staging/toggle`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ expectedVersion: 1, enabled: false, comment: 'Emergency kill switch' }),
    });

    await prisma.scheduledChange.update({
      where: { id: sched.id },
      data: { scheduledAt: new Date(Date.now() - 1000) },
    });
    const outcome = await schedulesService.executeOneDueSchedule();
    expect(outcome).toBe('failed');

    const flagAfterSched = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/flags/sched-ks`, { headers })
    ).json()) as any;
    expect(flagAfterSched.environments.staging.enabled).toBe(false);
    expect(flagAfterSched.environments.staging.version).toBe(2);

    const conflictAudit = await prisma.auditLog.findFirst({
      where: { orgId: owner.organization.id, entityId: sched.id, action: 'flag.schedule.conflicted' },
    });
    expect(conflictAudit).not.toBeNull();
  }, 30000);
});
