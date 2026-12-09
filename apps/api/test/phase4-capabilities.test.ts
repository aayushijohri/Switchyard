import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/db.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { hashPassword } from '../src/modules/auth/tokens.js';
import { schedulesService } from '../src/modules/schedules/schedules.service.js';
import { SwitchyardClient } from '@switchyard/sdk-node';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

describe('Phase 4 — Product Capabilities Integration Tests', () => {
  let server: Server;
  let baseUrl: string;
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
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
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    for (const orgId of createdOrgIds) {
      const projects = await prisma.project.findMany({ where: { orgId } });
      const projectIds = projects.map((p) => p.id);
      const envs = await prisma.environment.findMany({ where: { projectId: { in: projectIds } } });
      const envIds = envs.map((e) => e.id);
      const flags = await prisma.flag.findMany({ where: { projectId: { in: projectIds } } });
      const flagIds = flags.map((f) => f.id);
      const configs = await prisma.flagEnvironmentConfig.findMany({ where: { flagId: { in: flagIds } } });
      const configIds = configs.map((c) => c.id);

      await prisma.telemetrySample.deleteMany({ where: { environmentId: { in: envIds } } });
      await prisma.evaluationCount.deleteMany({ where: { environmentId: { in: envIds } } });
      await prisma.rolloutGuardrail.deleteMany({ where: { projectId: { in: projectIds } } });
      await prisma.scheduledChange.deleteMany({ where: { projectId: { in: projectIds } } });
      await prisma.approvalRequest.deleteMany({ where: { orgId } });
      await prisma.segment.deleteMany({ where: { projectId: { in: projectIds } } });
      await prisma.flagConfigRevision.deleteMany({ where: { flagEnvConfigId: { in: configIds } } });
      await prisma.auditLog.deleteMany({ where: { orgId } });
      await prisma.apiKey.deleteMany({ where: { environmentId: { in: envIds } } });
      await prisma.flagEnvironmentConfig.deleteMany({ where: { id: { in: configIds } } });
      await prisma.flag.deleteMany({ where: { id: { in: flagIds } } });
      await prisma.environment.deleteMany({ where: { id: { in: envIds } } });
      await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
      await prisma.membership.deleteMany({ where: { orgId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }

    if (createdUserIds.length > 0) {
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('Reusable targeting segments: CRUD, dependency checks, snapshot propagation, and SDK evaluation', async () => {
    const owner = await authService.signup({
      name: 'Seg Owner',
      email: `seg-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Seg Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${owner.accessToken}`,
    };

    // 1. Create segment 'early-access'
    const segRes = await fetch(`${baseUrl}/api/projects/my-first-project/segments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        key: 'early-access',
        name: 'Early Access Cohort',
        includedKeys: ['vip-1'],
        excludedKeys: ['blocked-1'],
        rules: [
          {
            id: 'r1',
            clauses: [{ attribute: 'plan', operator: 'eq', values: ['enterprise'] }],
          },
        ],
      }),
    });
    expect(segRes.status).toBe(201);

    // 2. Create flag and reference 'early-access'
    const flagRes = await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        key: 'beta-ui',
        name: 'Beta UI',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      }),
    });
    expect(flagRes.status).toBe(201);

    // Reject referencing non-existent segment
    const invalidSegRefRes = await fetch(
      `${baseUrl}/api/projects/my-first-project/flags/beta-ui/environments/production`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          expectedVersion: 1,
          enabled: true,
          config: {
            offVariant: 'false',
            rules: [
              {
                id: 'r_bad',
                enabled: true,
                clauses: [{ attribute: 'segment', operator: 'segmentMatch', values: ['nonexistent-seg'] }],
                serve: { type: 'variant', variant: 'true' },
              },
            ],
            fallthrough: { type: 'variant', variant: 'false' },
          },
        }),
      }
    );
    expect(invalidSegRefRes.status).toBe(422);

    // Reference valid segment 'early-access'
    const validSegRefRes = await fetch(
      `${baseUrl}/api/projects/my-first-project/flags/beta-ui/environments/production`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          expectedVersion: 1,
          enabled: true,
          config: {
            offVariant: 'false',
            rules: [
              {
                id: 'r_seg',
                enabled: true,
                clauses: [{ attribute: 'segment', operator: 'segmentMatch', values: ['early-access'] }],
                serve: { type: 'variant', variant: 'true' },
              },
            ],
            fallthrough: { type: 'variant', variant: 'false' },
          },
        }),
      }
    );
    expect(validSegRefRes.status).toBe(200);

    // 3. Cannot archive segment while referenced by 'beta-ui'
    const archiveBlockedRes = await fetch(`${baseUrl}/api/projects/my-first-project/segments/early-access`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ expectedVersion: 1, archived: true }),
    });
    expect(archiveBlockedRes.status).toBe(422);

    // Inspect usedByFlags
    const segDetailRes = await fetch(`${baseUrl}/api/projects/my-first-project/segments/early-access`, { headers });
    const segDetail = (await segDetailRes.json()) as any;
    expect(segDetail.usedByFlags.some((u: any) => u.flagKey === 'beta-ui')).toBe(true);

    // 4. Node SDK evaluates segment rules locally & receives segment updates!
    const keyRes = await fetch(`${baseUrl}/api/projects/my-first-project/environments/production/api-keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Seg SDK Key', type: 'server' }),
    });
    const keyData = (await keyRes.json()) as any;

    const client = new SwitchyardClient({ apiKey: keyData.key, baseUrl });
    expect(await client.waitForReady({ timeoutMs: 3000 })).toBe(true);

    expect(client.isEnabled('beta-ui', { key: 'vip-1' }, false)).toBe(true);
    expect(client.isEnabled('beta-ui', { key: 'blocked-1', plan: 'enterprise' }, false)).toBe(false);
    expect(client.isEnabled('beta-ui', { key: 'user-x', plan: 'enterprise' }, false)).toBe(true);
    expect(client.isEnabled('beta-ui', { key: 'user-y', plan: 'free' }, false)).toBe(false);

    // Update segment to include 'user-y' -> snapshot_version increments -> SDK picks it up
    const updateSegRes = await fetch(`${baseUrl}/api/projects/my-first-project/segments/early-access`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        expectedVersion: 1,
        includedKeys: ['vip-1', 'user-y'],
      }),
    });
    expect(updateSegRes.status).toBe(200);

    const refreshed = await client.fetchSnapshot();
    expect(refreshed.ok).toBe(true);
    expect(client.isEnabled('beta-ui', { key: 'user-y', plan: 'free' }, false)).toBe(true);
    await client.close();
  });

  it('Production approval workflow: blocks unapproved mutations, enforces separation of duties, and applies atomically', async () => {
    const owner = await authService.signup({
      name: 'Approval Owner',
      email: `app-owner-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Approval Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);

    // Add second editor
    const editorUser = await prisma.user.create({
      data: {
        name: 'Reviewer Editor',
        email: `app-editor-${randomUUID().slice(0, 8)}@example.com`,
        passwordHash: await hashPassword('StrongPassword123!'),
      },
    });
    createdUserIds.push(editorUser.id);
    await prisma.membership.create({
      data: { userId: editorUser.id, orgId: owner.organization.id, role: 'editor' },
    });
    const editorLogin = await authService.login({ email: editorUser.email, password: 'StrongPassword123!' });

    const ownerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.accessToken}` };
    const editorHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${editorLogin.accessToken}` };

    // Enable production approval + self-approval block
    const policyRes = await fetch(`${baseUrl}/api/projects/my-first-project/environments/production`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ requireApproval: true, requireSelfApprovalBlock: true }),
    });
    expect(policyRes.status).toBe(200);

    // Non-owner cannot disable approval policy
    const editorBypassPolicyRes = await fetch(`${baseUrl}/api/projects/my-first-project/environments/production`, {
      method: 'PATCH',
      headers: editorHeaders,
      body: JSON.stringify({ requireApproval: false }),
    });
    expect(editorBypassPolicyRes.status).toBe(403);

    // Create flag
    await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        key: 'prod-guarded-flag',
        name: 'Prod Guarded Flag',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      }),
    });

    // Direct toggle / PUT / schedule MUST be blocked (403 APPROVAL_REQUIRED)
    const directToggle = await fetch(
      `${baseUrl}/api/projects/my-first-project/flags/prod-guarded-flag/environments/production/toggle`,
      {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ expectedVersion: 1, enabled: true }),
      }
    );
    expect(directToggle.status).toBe(403);

    const scheduleBypass = await fetch(`${baseUrl}/api/projects/my-first-project/schedules`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        flagKey: 'prod-guarded-flag',
        envKey: 'production',
        actionType: 'toggle',
        proposedEnabled: true,
        scheduledAt: new Date(Date.now() + 60000).toISOString(),
      }),
    });
    expect(scheduleBypass.status).toBe(403);

    // Editor submits approval request
    const submitRes = await fetch(`${baseUrl}/api/projects/my-first-project/approvals`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify({
        flagKey: 'prod-guarded-flag',
        envKey: 'production',
        baseVersion: 1,
        proposedEnabled: true,
        proposedConfig: {
          offVariant: 'false',
          rules: [],
          fallthrough: { type: 'variant', variant: 'true' },
        },
        comment: 'Enable guarded flag in prod',
      }),
    });
    expect(submitRes.status).toBe(201);
    const reqJson = (await submitRes.json()) as any;

    // Separation of duties: requester CANNOT approve their own request
    const selfApprove = await fetch(`${baseUrl}/api/projects/my-first-project/approvals/${reqJson.id}/approve`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify({ comment: 'Self rubber stamp' }),
    });
    expect(selfApprove.status).toBe(403);

    // Owner approves -> applies atomically!
    const peerApprove = await fetch(`${baseUrl}/api/projects/my-first-project/approvals/${reqJson.id}/approve`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ comment: 'LGTM, ship it' }),
    });
    expect(peerApprove.status).toBe(200);
    const approvedData = (await peerApprove.json()) as any;
    expect(approvedData.status).toBe('applied');
    expect(approvedData.appliedVersion).toBe(2);

    // Verify flag is now enabled v2 in production
    const flagRes = await fetch(`${baseUrl}/api/projects/my-first-project/flags/prod-guarded-flag`, {
      headers: ownerHeaders,
    });
    const flagBody = (await flagRes.json()) as any;
    expect(flagBody.environments.production.enabled).toBe(true);
    expect(flagBody.environments.production.version).toBe(2);
  });

  it('Scheduled flag changes: idempotent single execution across concurrent workers & retry safety', async () => {
    const signup = await authService.signup({
      name: 'Sched User',
      email: `sched-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Sched Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${signup.accessToken}` };

    await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        key: 'scheduled-promo',
        name: 'Scheduled Promo',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      }),
    });

    const schedRes = await fetch(`${baseUrl}/api/projects/my-first-project/schedules`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'scheduled-promo',
        envKey: 'staging',
        actionType: 'toggle',
        proposedEnabled: true,
        scheduledAt: new Date(Date.now() + 60000).toISOString(),
        timezone: 'Asia/Kolkata',
        comment: 'Activate holiday promo',
      }),
    });
    expect(schedRes.status).toBe(201);
    const sched = (await schedRes.json()) as any;

    // Backdate scheduledAt in DB to simulate schedule becoming due
    await prisma.scheduledChange.update({
      where: { id: sched.id },
      data: { scheduledAt: new Date(Date.now() - 1000) },
    });

    // Run TWO concurrent worker batches simultaneously -> FOR UPDATE SKIP LOCKED guarantees single execution!
    const [w1, w2] = await Promise.all([
      schedulesService.runDueSchedules(),
      schedulesService.runDueSchedules(),
    ]);
    expect(w1.executed + w2.executed).toBe(1);

    // Re-running after completion executes 0 times (idempotent)
    const w3 = await schedulesService.runDueSchedules();
    expect(w3.executed).toBe(0);

    const updatedSched = await prisma.scheduledChange.findUniqueOrThrow({ where: { id: sched.id } });
    expect(updatedSched.status).toBe('completed');
    expect(updatedSched.appliedVersion).toBe(2);

    const flagRes = await fetch(`${baseUrl}/api/projects/my-first-project/flags/scheduled-promo`, { headers });
    const flagJson = (await flagRes.json()) as any;
    expect(flagJson.environments.staging.enabled).toBe(true);
  });

  it('Rollout guardrails, genuine evaluation analytics, and stale flag lifecycle management', async () => {
    const signup = await authService.signup({
      name: 'Telemetry Owner',
      email: `tele-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Telemetry Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${signup.accessToken}` };

    // Create flag & enable in production
    await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        key: 'guarded-checkout',
        name: 'Guarded Checkout',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      }),
    });

    await fetch(`${baseUrl}/api/projects/my-first-project/flags/guarded-checkout/environments/production/toggle`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ expectedVersion: 1, enabled: true }),
    });

    // Create guardrail: pause if error_rate > 0.05 with minSampleSize = 50
    const grRes = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'guarded-checkout',
        envKey: 'production',
        name: 'Error rate protection',
        metricName: 'error_rate',
        operator: 'gt',
        threshold: 0.05,
        minSampleSize: 50,
        windowMinutes: 15,
        action: 'pause',
      }),
    });
    expect(grRes.status).toBe(201);
    const gr = (await grRes.json()) as any;

    // 1. Evaluate with NO telemetry -> must return NO_DATA and keep flag enabled
    const evalNoDataRes = await fetch(
      `${baseUrl}/api/projects/my-first-project/guardrails/${gr.id}/evaluate`,
      { method: 'POST', headers }
    );
    const evalNoData = (await evalNoDataRes.json()) as any;
    expect(evalNoData.outcome).toBe('NO_DATA');
    expect(evalNoData.triggered).toBe(false);

    // Generate server SDK key
    const keyRes = await fetch(`${baseUrl}/api/projects/my-first-project/environments/production/api-keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Telemetry Server Key', type: 'server' }),
    });
    const keyData = (await keyRes.json()) as any;

    // 2. Initialize Node SDK with analytics enabled -> evaluate 5 times -> flush -> verify real analytics!
    const sdk = new SwitchyardClient({
      apiKey: keyData.key,
      baseUrl,
      analytics: { enabled: true },
    });
    expect(await sdk.waitForReady({ timeoutMs: 3000 })).toBe(true);
    for (let i = 0; i < 5; i++) {
      sdk.isEnabled('guarded-checkout', { key: `cust-${i}` }, false);
    }
    await sdk.flushAnalytics();

    const analyticsRes = await fetch(`${baseUrl}/api/projects/my-first-project/analytics?hours=24`, { headers });
    expect(analyticsRes.status).toBe(200);
    const analyticsJson = (await analyticsRes.json()) as any;
    expect(analyticsJson.hasData).toBe(true);
    expect(analyticsJson.totalEvaluations).toBe(5);
    expect(analyticsJson.byFlag[0].flagKey).toBe('guarded-checkout');

    // 3. Insufficient telemetry sample (sampleSize=10 < minSampleSize=50 even if error_rate=0.5) MUST NOT trigger!
    const now = Date.now();
    await sdk.reportTelemetry({
      flagKey: 'guarded-checkout',
      metricName: 'error_rate',
      value: 0.5,
      sampleSize: 10,
      windowStart: new Date(now - 120000),
      windowEnd: new Date(now - 60000),
    });

    const stillOnRes = await fetch(`${baseUrl}/api/projects/my-first-project/flags/guarded-checkout`, { headers });
    expect(((await stillOnRes.json()) as any).environments.production.enabled).toBe(true);

    // 4. Sufficient genuine telemetry sample (sampleSize=100, error_rate=0.12 > 0.05) MUST trigger pause!
    const ok = await sdk.reportTelemetry({
      flagKey: 'guarded-checkout',
      metricName: 'error_rate',
      value: 0.12,
      sampleSize: 100,
      windowStart: new Date(now - 60000),
      windowEnd: new Date(now),
    });
    expect(ok).toBe(true);

    const pausedRes = await fetch(`${baseUrl}/api/projects/my-first-project/flags/guarded-checkout`, { headers });
    const pausedJson = (await pausedRes.json()) as any;
    expect(pausedJson.environments.production.enabled).toBe(false);

    // 5. Flag lifecycle reports actual 5 evaluations and active status
    const lifecycleRes = await fetch(`${baseUrl}/api/projects/my-first-project/flags/lifecycle?staleDays=30`, {
      headers,
    });
    expect(lifecycleRes.status).toBe(200);
    const lifecycle = (await lifecycleRes.json()) as any;
    expect(lifecycle.items[0].evaluationsInWindow).toBe(5);
    expect(lifecycle.items[0].lifecycleStatus).toBe('active');

    await sdk.close();
  });
});
