import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/db.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { approvalsService } from '../src/modules/approvals/approvals.service.js';
import { schedulesService } from '../src/modules/schedules/schedules.service.js';
import {
  buildLatencyHistogram,
  computeQuantileFromSketches,
  guardrailsService,
} from '../src/modules/guardrails/guardrails.service.js';

describe('Final Quality Pass — Analytics Security, Guardrails, Approvals, Schedules & Pagination', () => {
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
    for (const orgId of createdOrgIds) {
      await prisma.telemetrySample.deleteMany({ where: { environment: { project: { orgId } } } });
      await prisma.analyticsIngestionBatch.deleteMany({ where: { environment: { project: { orgId } } } });
      await prisma.evaluationCount.deleteMany({ where: { environment: { project: { orgId } } } });
      await prisma.rolloutGuardrail.deleteMany({ where: { project: { orgId } } });
      await prisma.scheduledChange.deleteMany({ where: { orgId } });
      await prisma.approvalRequest.deleteMany({ where: { orgId } });
      await prisma.segment.deleteMany({ where: { project: { orgId } } });
      await prisma.flagConfigRevision.deleteMany({ where: { flagEnvConfig: { flag: { project: { orgId } } } } });
      await prisma.flagEnvironmentConfig.deleteMany({ where: { flag: { project: { orgId } } } });
      await prisma.flag.deleteMany({ where: { project: { orgId } } });
      await prisma.apiKey.deleteMany({ where: { environment: { project: { orgId } } } });
      await prisma.auditLog.deleteMany({ where: { orgId } });
      await prisma.environment.deleteMany({ where: { project: { orgId } } });
      await prisma.project.deleteMany({ where: { orgId } });
      await prisma.membership.deleteMany({ where: { orgId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    for (const userId of createdUserIds) {
      await prisma.refreshToken.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function setupProjectWithFlags(flagKeys: string[]) {
    const signup = await authService.signup({
      name: 'Hardening Owner',
      email: `hard-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Hardening Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${signup.accessToken}` };

    for (const key of flagKeys) {
      await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          key,
          name: `Flag ${key}`,
          kind: 'boolean',
          variants: [
            { key: 'true', value: true },
            { key: 'false', value: false },
          ],
        }),
      });
    }

    const srvRes = await fetch(`${baseUrl}/api/projects/my-first-project/environments/production/api-keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Server Key', type: 'server' }),
    });
    const cliRes = await fetch(`${baseUrl}/api/projects/my-first-project/environments/production/api-keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Client Key', type: 'client' }),
    });
    const serverKey = ((await srvRes.json()) as any).key as string;
    const clientKey = ((await cliRes.json()) as any).key as string;

    return { signup, headers, serverKey, clientKey };
  }

  it('1. Analytics security: rejects client keys, excessive counts & future timestamps, enforces batchId idempotency, keeps remote React eval counting working', async () => {
    const { headers, serverKey, clientKey } = await setupProjectWithFlags(['checkout-analytics']);

    // Client key MUST be rejected on POST /sdk/v1/events (browser cannot fabricate analytics)
    const cliIngest = await fetch(`${baseUrl}/sdk/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientKey}` },
      body: JSON.stringify({
        batchId: 'cli-batch-001',
        events: [{ flagKey: 'checkout-analytics', variantKey: 'true', reasonKind: 'FALLTHROUGH', count: 500 }],
      }),
    });
    expect(cliIngest.status).toBe(403);

    // Server key rejecting future timestamp (> 5 mins ahead)
    const futureRes = await fetch(`${baseUrl}/sdk/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        batchId: 'srv-future-001',
        events: [
          {
            flagKey: 'checkout-analytics',
            variantKey: 'true',
            reasonKind: 'FALLTHROUGH',
            hourBucket: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
            count: 5,
          },
        ],
      }),
    });
    expect(futureRes.status).toBe(422);

    // Server key rejecting excessive count (> 100,000)
    const excessRes = await fetch(`${baseUrl}/sdk/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        batchId: 'srv-excess-001',
        events: [{ flagKey: 'checkout-analytics', variantKey: 'true', reasonKind: 'FALLTHROUGH', count: 250_000 }],
      }),
    });
    expect(excessRes.status).toBe(422);

    // Valid idempotent server batch
    const batchPayload = {
      batchId: `srv-idem-${randomUUID().slice(0, 8)}`,
      events: [{ flagKey: 'checkout-analytics', variantKey: 'false', reasonKind: 'OFF', count: 12 }],
    };
    const ok1 = await fetch(`${baseUrl}/sdk/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify(batchPayload),
    });
    expect(ok1.status).toBe(202);
    expect(((await ok1.json()) as any).accepted).toBe(12);

    // Retrying same batchId MUST NOT duplicate counts
    const ok2 = await fetch(`${baseUrl}/sdk/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify(batchPayload),
    });
    expect(ok2.status).toBe(200);
    expect(((await ok2.json()) as any).duplicate).toBe(true);

    // Client key remote evaluation (/sdk/v1/evaluate) still counts server-side cleanly
    const evalRes = await fetch(`${baseUrl}/sdk/v1/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clientKey}` },
      body: JSON.stringify({ context: { key: 'browser-user-1' } }),
    });
    expect(evalRes.status).toBe(200);

    // Wait briefly for fire-and-forget remote eval recording, then check DB-aggregated analytics = 12 + 1 = 13
    await new Promise((r) => setTimeout(r, 200));
    const aggRes = await fetch(`${baseUrl}/api/projects/my-first-project/analytics?hours=24`, { headers });
    expect(aggRes.status).toBe(200);
    const agg = (await aggRes.json()) as any;
    expect(agg.totalEvaluations).toBe(13);
  }, 25000);

  it('2 & 3. Guardrail DDSketch p95 math, window guards, single-fire atomic lifecycle, system audit actor & explicit rearm', async () => {
    const { signup, headers, serverKey } = await setupProjectWithFlags(['latency-guarded']);

    // Pure DDSketch mathematical check: merging bimodal latency batches gives exact combined p95, NOT average of window p95s
    // Window A: 80 samples at 10ms (p95 = 10ms)
    // Window B: 20 samples at 500ms (p95 = 500ms)
    // Weighted average of p95s would wrongly report: 0.8*10 + 0.2*500 = 108ms!
    // Actual combined 95th percentile of 100 samples is index 95 -> cleanly ~500ms!
    const sketchA = buildLatencyHistogram(Array(80).fill(10));
    const sketchB = buildLatencyHistogram(Array(20).fill(500));
    const mergedP95 = computeQuantileFromSketches([sketchA, sketchB], 0.95);
    expect(mergedP95.totalSamples).toBe(100);
    expect(mergedP95.value).toBeGreaterThan(480);

    // Enable flag in production
    await fetch(`${baseUrl}/api/projects/my-first-project/flags/latency-guarded/environments/production/toggle`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ expectedVersion: 1, enabled: true }),
    });

    // Create p95 guardrail threshold > 200ms, minSampleSize=50
    const grRes = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'latency-guarded',
        envKey: 'production',
        name: 'Latency p95 shield',
        metricName: 'latency_p95_ms',
        operator: 'gt',
        threshold: 200,
        minSampleSize: 50,
        windowMinutes: 30,
        action: 'pause',
      }),
    });
    expect(grRes.status).toBe(201);
    const guardrail = (await grRes.json()) as any;
    expect(guardrail.status).toBe('armed');

    const baseTime = Date.now();

    // Future telemetry window rejected (422)
    const futureTele = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'latency-guarded',
        metricName: 'latency_p95_ms',
        value: 500,
        sampleSize: 100,
        windowStart: new Date(baseTime + 30 * 60_000).toISOString(),
        windowEnd: new Date(baseTime + 35 * 60_000).toISOString(),
      }),
    });
    expect(futureTele.status).toBe(422);

    // Ingest Window 1: 80 healthy samples at 10ms with DDSketch & idempotencyKey
    const win1Payload = {
      flagKey: 'latency-guarded',
      metricName: 'latency_p95_ms',
      value: 10,
      sampleSize: 80,
      histogramBuckets: sketchA,
      idempotencyKey: 'win-1-idem',
      windowStart: new Date(baseTime - 120_000).toISOString(),
      windowEnd: new Date(baseTime - 60_000).toISOString(),
    };
    const t1 = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify(win1Payload),
    });
    expect(t1.status).toBe(202);

    // Duplicate idempotencyKey returns duplicate=true safely (no error, no double count)
    const t1Dup = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify(win1Payload),
    });
    expect(t1Dup.status).toBe(202);
    expect(((await t1Dup.json()) as any).duplicate).toBe(true);

    // Overlapping window with DIFFERENT idempotencyKey rejected (409 OVERLAPPING_TELEMETRY_WINDOW)
    const overlapRes = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'latency-guarded',
        metricName: 'latency_p95_ms',
        value: 10,
        sampleSize: 80,
        histogramBuckets: sketchA,
        idempotencyKey: 'win-overlap-key',
        windowStart: new Date(baseTime - 90_000).toISOString(),
        windowEnd: new Date(baseTime - 30_000).toISOString(),
      }),
    });
    expect(overlapRes.status).toBe(409);

    // Ingest Window 2: 20 high-latency samples at 500ms -> combined DDSketch p95 > 480ms (>200ms threshold) -> triggers!
    const t2 = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'latency-guarded',
        metricName: 'latency_p95_ms',
        value: 500,
        sampleSize: 20,
        histogramBuckets: sketchB,
        idempotencyKey: 'win-2-idem',
        windowStart: new Date(baseTime - 60_000).toISOString(),
        windowEnd: new Date(baseTime).toISOString(),
      }),
    });
    expect(t2.status).toBe(202);

    // Verify flag paused & guardrail transitioned to `triggered` + `enabled: false`
    const flagAfter = await (await fetch(`${baseUrl}/api/projects/my-first-project/flags/latency-guarded`, { headers })).json() as any;
    expect(flagAfter.environments.production.enabled).toBe(false);

    const grRow = await prisma.rolloutGuardrail.findUniqueOrThrow({ where: { id: guardrail.id } });
    expect(grRow.status).toBe('triggered');
    expect(grRow.enabled).toBe(false);
    expect(grRow.createdBy).toBe(signup.user.id);

    // Verify audit log recorded automated action with actorUserId=null (system), NOT falsely blamed on creating user
    const triggerAudit = await prisma.auditLog.findFirst({
      where: { orgId: signup.organization.id, action: 'guardrail.triggered', entityId: guardrail.id },
    });
    expect(triggerAudit).not.toBeNull();
    expect(triggerAudit!.actorUserId).toBeNull();
    expect((triggerAudit!.after as any).configuredBy).toBe(signup.user.id);
    expect((triggerAudit!.after as any).systemActor).toBe('rollout_guardrail');

    // Re-evaluating triggered guardrail or firing concurrently does NOT trigger again
    const [reEval1, reEval2] = await Promise.all([
      fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${guardrail.id}/evaluate`, { method: 'POST', headers }),
      fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${guardrail.id}/evaluate`, { method: 'POST', headers }),
    ]);
    expect(((await reEval1.json()) as any).outcome).toBe('ALREADY_TRIGGERED');
    expect(((await reEval2.json()) as any).outcome).toBe('ALREADY_TRIGGERED');

    // Cannot bypass rearm with PATCH enabled=true
    const badResume = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${guardrail.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: true }),
    });
    expect(badResume.status).toBe(409);

    // Explicit re-arm works
    const rearmRes = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${guardrail.id}/rearm`, {
      method: 'POST',
      headers,
    });
    expect(rearmRes.status).toBe(200);
    expect((await rearmRes.json() as any).status).toBe('armed');
  }, 25000);

  it('4. Approval expiry commits expired status & audit record cleanly before returning 409 conflict + pagination', async () => {
    const { signup, headers } = await setupProjectWithFlags(['approval-expiry-flag']);

    // Create 3 approval requests so we also test cursor pagination
    const createdIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${baseUrl}/api/projects/my-first-project/approvals`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          flagKey: 'approval-expiry-flag',
          envKey: 'production',
          baseVersion: 1,
          proposedEnabled: true,
          proposedConfig: { offVariant: 'false', fallthrough: { type: 'variant', variant: 'true' }, rules: [] },
          comment: `Request ${i}`,
        }),
      });
      expect(r.status).toBe(201);
      createdIds.push(((await r.json()) as any).id);
    }

    // Cursor pagination check: limit=2 returns nextCursor, page 2 returns remaining 1 item
    const page1 = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/approvals?limit=2`, { headers })
    ).json()) as any;
    expect(page1.items.length).toBe(2);
    expect(typeof page1.nextCursor).toBe('string');

    const page2 = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/approvals?limit=2&cursor=${page1.nextCursor}`, { headers })
    ).json()) as any;
    expect(page2.items.length).toBe(1);
    expect(page2.nextCursor).toBeNull();

    // Register a second reviewer in the same org (production enforces requireSelfApprovalBlock=true)
    const reviewerSignup = await authService.signup({
      name: 'Reviewer Editor',
      email: `rev-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Reviewer Temp Org',
    });
    createdOrgIds.push(reviewerSignup.organization.id);
    createdUserIds.push(reviewerSignup.user.id);
    await prisma.membership.deleteMany({ where: { userId: reviewerSignup.user.id } });
    await prisma.membership.create({
      data: {
        orgId: signup.organization.id,
        userId: reviewerSignup.user.id,
        role: 'editor',
      },
    });
    const reviewerLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: reviewerSignup.user.email,
        password: 'StrongPassword123!',
        orgId: signup.organization.id,
      }),
    });
    const reviewerToken = ((await reviewerLoginRes.json()) as any).accessToken;
    const reviewerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${reviewerToken}` };

    // Mark first approval overdue & test direct approveRequest commit-before-throw!
    const targetId = createdIds[0]!;
    await prisma.approvalRequest.update({
      where: { id: targetId },
      data: { expiresAt: new Date(Date.now() - 10_000) },
    });

    const expRes = await fetch(`${baseUrl}/api/projects/my-first-project/approvals/${targetId}/approve`, {
      method: 'POST',
      headers: reviewerHeaders,
      body: JSON.stringify({ comment: 'Attempting late approval' }),
    });
    expect(expRes.status).toBe(409);

    // MUST BE COMMITTED in DB (NOT rolled back!) with audit row!
    const persisted = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: targetId } });
    expect(persisted.status).toBe('expired');
    const expAudit = await prisma.auditLog.findFirst({
      where: { orgId: signup.organization.id, entityId: targetId, action: 'approval.expired' },
    });
    expect(expAudit).not.toBeNull();

    // Mark second & third approvals overdue -> test concurrent approve vs bulk sweep idempotency
    const sweepId = createdIds[1]!;
    const raceId = createdIds[2]!;
    await prisma.approvalRequest.updateMany({
      where: { id: { in: [sweepId, raceId] } },
      data: { expiresAt: new Date(Date.now() - 10_000) },
    });
    const [raceApprove, sweptCount] = await Promise.all([
      fetch(`${baseUrl}/api/projects/my-first-project/approvals/${raceId}/approve`, {
        method: 'POST',
        headers: reviewerHeaders,
        body: JSON.stringify({}),
      }),
      approvalsService.expireOverdueRequests(persisted.projectId, signup.organization.id),
    ]);
    expect(raceApprove.status).toBe(409);
    expect(sweptCount).toBeGreaterThanOrEqual(1);
    const sweptAudit = await prisma.auditLog.findFirst({
      where: { orgId: signup.organization.id, entityId: sweepId, action: 'approval.expired' },
    });
    expect(sweptAudit).not.toBeNull();
  }, 25000);

  it('5 & 9. Schedule failure handling cannot overwrite completed schedules + cursor pagination works across schedules/segments', async () => {
    const { headers } = await setupProjectWithFlags(['sched-race-flag']);

    // Create 3 schedules to test pagination + completion race
    const schedIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const s = await fetch(`${baseUrl}/api/projects/my-first-project/schedules`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          flagKey: 'sched-race-flag',
          envKey: 'staging',
          actionType: 'toggle',
          proposedEnabled: true,
          scheduledAt: new Date(Date.now() + (i + 1) * 60_000).toISOString(),
          timezone: 'America/New_York',
          comment: `Sched ${i}`,
        }),
      });
      expect(s.status).toBe(201);
      schedIds.push(((await s.json()) as any).id);
    }

    // Cursor pagination for schedules
    const sPage1 = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/schedules?limit=2`, { headers })
    ).json()) as any;
    expect(sPage1.items.length).toBe(2);
    expect(typeof sPage1.nextCursor).toBe('string');
    const sPage2 = (await (
      await fetch(`${baseUrl}/api/projects/my-first-project/schedules?limit=2&cursor=${sPage1.nextCursor}`, { headers })
    ).json()) as any;
    expect(sPage2.items.length).toBe(1);

    // Invalid cursor must return 422
    const badCursor = await fetch(`${baseUrl}/api/projects/my-first-project/schedules?cursor=not-a-uuid`, { headers });
    expect(badCursor.status).toBe(422);

    // Make schedIds[0] due, execute it, then verify concurrent/stale recordFailureIfPending CANNOT overwrite `completed`
    await prisma.scheduledChange.update({
      where: { id: schedIds[0]! },
      data: { scheduledAt: new Date(Date.now() - 5000) },
    });
    const execOutcome = await schedulesService.executeOneDueSchedule();
    expect(execOutcome).toBe('executed');

    // Attempt stale failure update on already-completed schedule -> must remain completed!
    await schedulesService.recordFailureIfPending(schedIds[0]!, new Error('Simulated late failure from slow worker'));
    const completedRow = await prisma.scheduledChange.findUniqueOrThrow({ where: { id: schedIds[0]! } });
    expect(completedRow.status).toBe('completed');
    expect(completedRow.lastError).toBeNull();

    // Pending schedule records retry errors up to MAX_EXECUTION_ATTEMPTS cleanly
    await schedulesService.recordFailureIfPending(schedIds[1]!, new Error('Transient attempt 1'));
    const retryRow1 = await prisma.scheduledChange.findUniqueOrThrow({ where: { id: schedIds[1]! } });
    expect(retryRow1.status).toBe('pending');
    expect(retryRow1.executionAttempts).toBe(1);
    expect(retryRow1.lastError).toBe('Transient attempt 1');
  }, 25000);

  it('6 (P1). Guardrail observation-window excludes oversized 60m & sub-hour hourly buckets while accepting contained 15m windows', async () => {
    const { headers, serverKey } = await setupProjectWithFlags(['window-strict-flag', 'hourly-subhour-flag']);

    // Enable both flags in production
    await fetch(`${baseUrl}/api/projects/my-first-project/flags/window-strict-flag/environments/production/toggle`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ expectedVersion: 1, enabled: true }),
    });
    await fetch(`${baseUrl}/api/projects/my-first-project/flags/hourly-subhour-flag/environments/production/toggle`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ expectedVersion: 1, enabled: true }),
    });

    // Guardrail 1: 15-min error_rate > 0.05 (minSampleSize=50)
    const grRes = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'window-strict-flag',
        envKey: 'production',
        name: '15m Window Strict Guard',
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

    const now = Date.now();

    // Case 1: 60-minute window ending now MUST BE EXCLUDED by 15-minute guardrail (even with 500 bad samples!)
    const wideRes = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'window-strict-flag',
        metricName: 'error_rate',
        value: 0.5,
        sampleSize: 500,
        idempotencyKey: 'wide-60m-1',
        windowStart: new Date(now - 60 * 60_000).toISOString(),
        windowEnd: new Date(now).toISOString(),
      }),
    });
    expect(wideRes.status).toBe(202);
    const wideBody = (await wideRes.json()) as any;
    expect(wideBody.guardrailsEvaluated[0].outcome).toBe('NO_DATA');
    expect(wideBody.guardrailsEvaluated[0].triggered).toBe(false);

    // Case 2: Insufficient eligible 15m samples (20 < 50) MUST NOT trigger
    // Use an earlier non-overlapping 5m sub-window inside 15m: [now - 14m, now - 9m]
    const insRes = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'window-strict-flag',
        metricName: 'error_rate',
        value: 0.8,
        sampleSize: 20,
        idempotencyKey: 'sub-insuff-1',
        windowStart: new Date(now - 14 * 60_000).toISOString(),
        windowEnd: new Date(now - 9 * 60_000).toISOString(),
      }),
    });
    // Wait: remove the 60m overlapping sample first or use a second window for contained test?
    // Notice wide-60m-1 spans [now-60m, now], so inserting inside [now-60m, now] hits overlapping-window 409 unless on clean flag/after cleanup!
    // Expect 409 from overlap -> clean wide-60m-1 to test clean contained 15m telemetry next!
    expect(insRes.status).toBe(409);

    await prisma.telemetrySample.deleteMany({ where: { id: wideBody.sampleId } });

    // Now ingest insufficient eligible 15m sample cleanly ([now - 14m, now - 9m], n=20 < min=50)
    const insClean = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'window-strict-flag',
        metricName: 'error_rate',
        value: 0.8,
        sampleSize: 20,
        idempotencyKey: 'sub-insuff-clean',
        windowStart: new Date(now - 14 * 60_000).toISOString(),
        windowEnd: new Date(now - 9 * 60_000).toISOString(),
      }),
    });
    expect(insClean.status).toBe(202);
    const insBody = (await insClean.json()) as any;
    expect(insBody.guardrailsEvaluated[0].outcome).toBe('INSUFFICIENT_DATA');
    expect(insBody.guardrailsEvaluated[0].triggered).toBe(false);

    // Case 3: Sub-hour (15m) evaluation_error_rate guardrail MUST NOT use coarse hourly evaluation_counts
    const hrGrRes = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'hourly-subhour-flag',
        envKey: 'production',
        name: '15m Eval Error Guard',
        metricName: 'evaluation_error_rate',
        operator: 'gt',
        threshold: 0.05,
        minSampleSize: 10,
        windowMinutes: 15,
        action: 'pause',
      }),
    });
    expect(hrGrRes.status).toBe(201);
    const hrGr = (await hrGrRes.json()) as any;

    const batchRes = await fetch(`${baseUrl}/sdk/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        batchId: `subhour-hourly-${randomUUID().slice(0, 8)}`,
        events: [{ flagKey: 'hourly-subhour-flag', variantKey: '__default__', reasonKind: 'ERROR', count: 100 }],
      }),
    });
    expect(batchRes.status).toBe(202);

    const hrEvalRes = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${hrGr.id}/evaluate`, {
      method: 'POST',
      headers,
    });
    expect(hrEvalRes.status).toBe(200);
    const hrEval = (await hrEvalRes.json()) as any;
    expect(hrEval.outcome).toBe('NO_DATA');
    expect(hrEval.triggered).toBe(false);

    // Case 4: Fully contained 15m sample (combining [now-14m, now-9m] (20) + [now-9m, now] (40) = 60 >= 50) IS accepted & triggers!
    const containedRes = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'window-strict-flag',
        metricName: 'error_rate',
        value: 0.2,
        sampleSize: 40,
        idempotencyKey: 'contained-15m-2',
        windowStart: new Date(now - 9 * 60_000).toISOString(),
        windowEnd: new Date(now).toISOString(),
      }),
    });
    expect(containedRes.status).toBe(202);
    const containedBody = (await containedRes.json()) as any;
    expect(containedBody.guardrailsEvaluated[0].outcome).toBe('TRIGGERED');
    expect(containedBody.guardrailsEvaluated[0].triggered).toBe(true);
    expect(gr.id).toBe(containedBody.guardrailsEvaluated[0].guardrailId);
  }, 25000);

  it('7 (P1). Closes triggered guardrail re-arm bypass (PATCH enabled=false -> enabled=true rejected) and protects concurrent trigger/update races', async () => {
    const { signup, headers, serverKey } = await setupProjectWithFlags(['rearm-guard-flag', 'concurrent-guard-flag']);

    for (const key of ['rearm-guard-flag', 'concurrent-guard-flag']) {
      await fetch(`${baseUrl}/api/projects/my-first-project/flags/${key}/environments/production/toggle`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ expectedVersion: 1, enabled: true }),
      });
    }

    const createGr = async (flagKey: string) => {
      const res = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          flagKey,
          envKey: 'production',
          name: `Guard ${flagKey}`,
          metricName: 'error_rate',
          operator: 'gt',
          threshold: 0.05,
          minSampleSize: 50,
          windowMinutes: 15,
          action: 'pause',
        }),
      });
      return (await res.json()) as any;
    };

    const g1 = await createGr('rearm-guard-flag');
    const now = Date.now();

    // Trigger g1 via high error_rate telemetry
    await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'rearm-guard-flag',
        metricName: 'error_rate',
        value: 0.3,
        sampleSize: 100,
        idempotencyKey: 'trigger-rearm-1',
        windowStart: new Date(now - 60_000).toISOString(),
        windowEnd: new Date(now).toISOString(),
      }),
    });

    // 1. Triggered -> PATCH enabled:false MUST NOT transition status to paused; must preserve triggered
    const p1 = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${g1.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: false, name: 'Renamed While Triggered' }),
    });
    expect(p1.status).toBe(200);
    const p1Json = (await p1.json()) as any;
    expect(p1Json.status).toBe('triggered');
    expect(p1Json.enabled).toBe(false);
    expect(p1Json.name).toBe('Renamed While Triggered');

    // 2. Subsequent PATCH enabled:true MUST STILL be rejected (409 REARM_REQUIRED) -> bypass closed!
    const p2 = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${g1.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: true }),
    });
    expect(p2.status).toBe(409);

    // 3. Explicit POST /rearm re-arms guardrail and records guardrail.rearmed audit log
    const rearmRes = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${g1.id}/rearm`, {
      method: 'POST',
      headers,
    });
    expect(rearmRes.status).toBe(200);
    const rearmed = (await rearmRes.json()) as any;
    expect(rearmed.status).toBe('armed');
    expect(rearmed.enabled).toBe(true);
    const rearmAudit = await prisma.auditLog.findFirst({
      where: { orgId: signup.organization.id, entityId: g1.id, action: 'guardrail.rearmed' },
    });
    expect(rearmAudit).not.toBeNull();

    // 4. Concurrent evaluate/trigger + PATCH { enabled: false } cannot leave triggered state corrupted
    const g2 = await createGr('concurrent-guard-flag');
    const flagRow = await prisma.flag.findFirstOrThrow({
      where: { key: 'concurrent-guard-flag', project: { orgId: signup.organization.id } },
      include: { configs: { where: { environment: { key: 'production' } } } },
    });
    await prisma.telemetrySample.create({
      data: {
        environmentId: flagRow.configs[0]!.environmentId,
        flagId: flagRow.id,
        metricName: 'error_rate',
        value: 0.4,
        sampleSize: 100,
        idempotencyKey: 'concurrent-trigger-sample',
        windowStart: new Date(now - 60_000),
        windowEnd: new Date(now),
      },
    });

    await Promise.all([
      fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${g2.id}/evaluate`, { method: 'POST', headers }),
      fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${g2.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ threshold: 0.04, enabled: false }),
      }),
    ]);

    const g2After = await prisma.rolloutGuardrail.findUniqueOrThrow({ where: { id: g2.id } });
    // Either trigger happened first (and PATCH preserved triggered + threshold) OR PATCH paused before trigger;
    // in ALL serializations, triggered guardrails NEVER revert to armed on ordinary PATCH!
    const retryBypass = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${g2.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ enabled: true }),
    });
    if (g2After.status === 'triggered') {
      expect(retryBypass.status).toBe(409);
      expect(g2After.enabled).toBe(false);
    } else {
      expect(g2After.status).toBe('paused');
    }
  }, 25000);

  it('8 & 9 (P2). Schedule records failure audit when target flag disappears + /sdk/v1/events requires batchId', async () => {
    const { signup, headers, serverKey } = await setupProjectWithFlags(['sched-deleted-flag', 'batch-req-flag']);

    // P2-4: Missing batchId on POST /sdk/v1/events must be rejected with 422
    const missingBatchRes = await fetch(`${baseUrl}/sdk/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        events: [{ flagKey: 'batch-req-flag', variantKey: 'true', reasonKind: 'FALLTHROUGH', count: 1 }],
      }),
    });
    expect(missingBatchRes.status).toBe(422);

    // P2-3: Schedule target missing audit
    const schedRes = await fetch(`${baseUrl}/api/projects/my-first-project/schedules`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'sched-deleted-flag',
        envKey: 'staging',
        actionType: 'toggle',
        proposedEnabled: true,
        scheduledAt: new Date(Date.now() + 60_000).toISOString(),
        timezone: 'UTC',
      }),
    });
    expect(schedRes.status).toBe(201);
    const sched = (await schedRes.json()) as any;

    // Remove the target FlagEnvironmentConfig row (simulating deleted/missing target config while schedule still exists)
    const flagObj = await prisma.flag.findFirstOrThrow({
      where: { key: 'sched-deleted-flag', project: { orgId: signup.organization.id } },
    });
    await prisma.flagEnvironmentConfig.deleteMany({
      where: { flagId: flagObj.id, environmentId: sched.environmentId },
    });
    await prisma.scheduledChange.update({
      where: { id: sched.id },
      data: { scheduledAt: new Date(Date.now() - 1000) },
    });

    const outcome = await schedulesService.executeOneDueSchedule();
    expect(outcome).toBe('failed');

    const failedSched = await prisma.scheduledChange.findUniqueOrThrow({ where: { id: sched.id } });
    expect(failedSched.status).toBe('failed');
    expect(failedSched.lastError).toContain('no longer exists');

    const failAudit = await prisma.auditLog.findFirst({
      where: { orgId: signup.organization.id, entityId: sched.id, action: 'flag.schedule.failed' },
    });
    expect(failAudit).not.toBeNull();
    expect((failAudit!.after as any).reason).toBe('TARGET_NOT_FOUND');
  }, 25000);

  it('10 (P1). Guardrail evaluation locks & recalculates against fresh config on concurrent policy edits and triggers at most once', async () => {
    const { signup, headers, serverKey } = await setupProjectWithFlags([
      'race-thresh-flag',
      'race-win-flag',
      'race-min-flag',
      'race-op-flag',
      'race-dup-flag',
    ]);

    for (const key of ['race-thresh-flag', 'race-win-flag', 'race-min-flag', 'race-op-flag', 'race-dup-flag']) {
      await fetch(`${baseUrl}/api/projects/my-first-project/flags/${key}/environments/production/toggle`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ expectedVersion: 1, enabled: true }),
      });
    }

    const createGr = async (payload: Record<string, unknown>) => {
      const r = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      expect(r.status).toBe(201);
      return (await r.json()) as any;
    };

    const now = Date.now();

    // Helper: holds a FOR UPDATE lock on the guardrail row until eval starts waiting, mutates the guardrail config, commits!
    const runEvalAgainstConcurrentPolicyUpdate = async (
      guardrailId: string,
      txMutation: (tx: any) => Promise<void>
    ) => {
      let evalPromise!: Promise<any>;
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM rollout_guardrails WHERE id = ${guardrailId}::uuid FOR UPDATE;`;
        evalPromise = guardrailsService.evaluateGuardrail(guardrailId);
        // Yield briefly so evaluateGuardrail blocks cleanly waiting for the FOR UPDATE row lock
        await new Promise((r) => setTimeout(r, 80));
        await txMutation(tx);
      });
      return await evalPromise;
    };

    // 1. Threshold raised concurrently from 0.05 -> 0.50 (observed 0.15) -> must evaluate against 0.50 and stay HEALTHY
    const gThresh = await createGr({
      flagKey: 'race-thresh-flag',
      envKey: 'production',
      name: 'Threshold Race',
      metricName: 'error_rate',
      operator: 'gt',
      threshold: 0.05,
      minSampleSize: 20,
      windowMinutes: 15,
      action: 'pause',
    });
    const tRow = await prisma.flag.findFirstOrThrow({
      where: { key: 'race-thresh-flag', project: { orgId: signup.organization.id } },
      include: { configs: { where: { environment: { key: 'production' } } } },
    });
    await prisma.telemetrySample.create({
      data: {
        environmentId: tRow.configs[0]!.environmentId,
        flagId: tRow.id,
        metricName: 'error_rate',
        value: 0.15,
        sampleSize: 50,
        idempotencyKey: 'race-thresh-sample',
        windowStart: new Date(now - 60_000),
        windowEnd: new Date(now),
      },
    });

    const threshRes = await runEvalAgainstConcurrentPolicyUpdate(gThresh.id, async (tx) => {
      await tx.rolloutGuardrail.update({ where: { id: gThresh.id }, data: { threshold: 0.5 } });
    });
    expect(threshRes.outcome).toBe('HEALTHY');
    expect(threshRes.triggered).toBe(false);

    // 2. Observation window shrunk concurrently from 60m -> 5m while sample is at [now - 20m, now - 10m] -> NO_DATA!
    const gWin = await createGr({
      flagKey: 'race-win-flag',
      envKey: 'production',
      name: 'Window Race',
      metricName: 'error_rate',
      operator: 'gt',
      threshold: 0.05,
      minSampleSize: 20,
      windowMinutes: 60,
      action: 'pause',
    });
    const wRow = await prisma.flag.findFirstOrThrow({
      where: { key: 'race-win-flag', project: { orgId: signup.organization.id } },
      include: { configs: { where: { environment: { key: 'production' } } } },
    });
    await prisma.telemetrySample.create({
      data: {
        environmentId: wRow.configs[0]!.environmentId,
        flagId: wRow.id,
        metricName: 'error_rate',
        value: 0.4,
        sampleSize: 60,
        idempotencyKey: 'race-win-sample',
        windowStart: new Date(now - 20 * 60_000),
        windowEnd: new Date(now - 10 * 60_000),
      },
    });

    const winRes = await runEvalAgainstConcurrentPolicyUpdate(gWin.id, async (tx) => {
      await tx.rolloutGuardrail.update({ where: { id: gWin.id }, data: { windowMinutes: 5 } });
    });
    expect(winRes.outcome).toBe('NO_DATA');
    expect(winRes.triggered).toBe(false);

    // 3. Minimum sample size raised concurrently from 10 -> 200 (observed 40 samples) -> INSUFFICIENT_DATA!
    const gMin = await createGr({
      flagKey: 'race-min-flag',
      envKey: 'production',
      name: 'Min Sample Race',
      metricName: 'error_rate',
      operator: 'gt',
      threshold: 0.05,
      minSampleSize: 10,
      windowMinutes: 15,
      action: 'pause',
    });
    const mRow = await prisma.flag.findFirstOrThrow({
      where: { key: 'race-min-flag', project: { orgId: signup.organization.id } },
      include: { configs: { where: { environment: { key: 'production' } } } },
    });
    await prisma.telemetrySample.create({
      data: {
        environmentId: mRow.configs[0]!.environmentId,
        flagId: mRow.id,
        metricName: 'error_rate',
        value: 0.4,
        sampleSize: 40,
        idempotencyKey: 'race-min-sample',
        windowStart: new Date(now - 60_000),
        windowEnd: new Date(now),
      },
    });

    const minRes = await runEvalAgainstConcurrentPolicyUpdate(gMin.id, async (tx) => {
      await tx.rolloutGuardrail.update({ where: { id: gMin.id }, data: { minSampleSize: 200 } });
    });
    expect(minRes.outcome).toBe('INSUFFICIENT_DATA');
    expect(minRes.triggered).toBe(false);

    // 4. Metric & operator changed concurrently -> equality `gte` 0.2 -> `gt` 0.2 AND metric `error_rate` -> `latency_p95_ms`
    const gOp = await createGr({
      flagKey: 'race-op-flag',
      envKey: 'production',
      name: 'Operator & Metric Race',
      metricName: 'error_rate',
      operator: 'gte',
      threshold: 0.2,
      minSampleSize: 10,
      windowMinutes: 15,
      action: 'pause',
    });
    const oRow = await prisma.flag.findFirstOrThrow({
      where: { key: 'race-op-flag', project: { orgId: signup.organization.id } },
      include: { configs: { where: { environment: { key: 'production' } } } },
    });
    await prisma.telemetrySample.create({
      data: {
        environmentId: oRow.configs[0]!.environmentId,
        flagId: oRow.id,
        metricName: 'error_rate',
        value: 0.2,
        sampleSize: 40,
        idempotencyKey: 'race-op-sample',
        windowStart: new Date(now - 60_000),
        windowEnd: new Date(now),
      },
    });

    // Concurrently flip operator `gte` -> `gt` (exact 0.2 is no longer > 0.2!)
    const opRes = await runEvalAgainstConcurrentPolicyUpdate(gOp.id, async (tx) => {
      await tx.rolloutGuardrail.update({ where: { id: gOp.id }, data: { operator: 'gt' } });
    });
    expect(opRes.outcome).toBe('HEALTHY');
    expect(opRes.triggered).toBe(false);

    // Now switch metricName concurrently from `error_rate` -> `latency_p95_ms` via PATCH + locked race -> NO_DATA (no false rollback on stale error_rate!)
    await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${gOp.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ operator: 'gte' }),
    });
    const metricRes = await runEvalAgainstConcurrentPolicyUpdate(gOp.id, async (tx) => {
      await tx.rolloutGuardrail.update({ where: { id: gOp.id }, data: { metricName: 'latency_p95_ms', threshold: 250 } });
    });
    expect(metricRes.outcome).toBe('NO_DATA');
    expect(metricRes.triggered).toBe(false);

    // 5 & 6. Two concurrent evaluate calls + concurrent PATCH cannot duplicate rollbacks OR overwrite triggered state
    const gDup = await createGr({
      flagKey: 'race-dup-flag',
      envKey: 'production',
      name: 'Duplicate Eval Guard',
      metricName: 'error_rate',
      operator: 'gt',
      threshold: 0.05,
      minSampleSize: 10,
      windowMinutes: 15,
      action: 'pause',
    });
    const dRow = await prisma.flag.findFirstOrThrow({
      where: { key: 'race-dup-flag', project: { orgId: signup.organization.id } },
      include: { configs: { where: { environment: { key: 'production' } } } },
    });
    await prisma.telemetrySample.create({
      data: {
        environmentId: dRow.configs[0]!.environmentId,
        flagId: dRow.id,
        metricName: 'error_rate',
        value: 0.5,
        sampleSize: 60,
        idempotencyKey: 'race-dup-sample',
        windowStart: new Date(now - 60_000),
        windowEnd: new Date(now),
      },
    });

    const [e1, e2] = await Promise.all([
      guardrailsService.evaluateGuardrail(gDup.id),
      guardrailsService.evaluateGuardrail(gDup.id),
    ]);
    const triggeredCount = [e1, e2].filter((r) => r.triggered).length;
    expect(triggeredCount).toBe(1);
    expect([e1.outcome, e2.outcome].sort()).toEqual(['ALREADY_TRIGGERED', 'TRIGGERED']);

    // Concurrent ordinary PATCH after trigger preserves triggered status
    const afterPatch = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails/${gDup.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ threshold: 0.99, enabled: false }),
    });
    expect(afterPatch.status).toBe(200);
    expect(((await afterPatch.json()) as any).status).toBe('triggered');
    expect(serverKey.startsWith('sy_srv_')).toBe(true);
  }, 25000);

  it('11 (P1). Hourly evaluation_counts never establish rolling-window coverage for guardrail rollbacks', async () => {
    const { signup, headers, serverKey } = await setupProjectWithFlags(['hourly-rolling-flag']);

    await fetch(`${baseUrl}/api/projects/my-first-project/flags/hourly-rolling-flag/environments/production/toggle`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ expectedVersion: 1, enabled: true }),
    });

    // Configure 60-minute evaluation_error_rate guardrail (e.g., rolling 11:35 -> 12:35)
    const grRes = await fetch(`${baseUrl}/api/projects/my-first-project/guardrails`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        flagKey: 'hourly-rolling-flag',
        envKey: 'production',
        name: '60m Evaluation Error Shield',
        metricName: 'evaluation_error_rate',
        operator: 'gt',
        threshold: 0.05,
        minSampleSize: 20,
        windowMinutes: 60,
        action: 'pause',
      }),
    });
    expect(grRes.status).toBe(201);
    const gr = (await grRes.json()) as any;

    // 1. Missing hourly buckets & no granular telemetry -> NO_DATA (never assumes 0 evaluations)
    const missingEval = await guardrailsService.evaluateGuardrail(gr.id);
    expect(missingEval.outcome).toBe('NO_DATA');
    expect(missingEval.triggered).toBe(false);

    // 2. Partial/incomplete current-hour hourly bucket ingested into evaluation_counts -> still NO_DATA for guardrail,
    //    while dashboard analytics continues serving the hourly bucket accurately!
    const batchRes = await fetch(`${baseUrl}/sdk/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        batchId: `hourly-partial-${randomUUID().slice(0, 8)}`,
        events: [{ flagKey: 'hourly-rolling-flag', variantKey: '__default__', reasonKind: 'ERROR', count: 250 }],
      }),
    });
    expect(batchRes.status).toBe(202);

    const partialEval = await guardrailsService.evaluateGuardrail(gr.id);
    expect(partialEval.outcome).toBe('NO_DATA');
    expect(partialEval.triggered).toBe(false);

    // Dashboard analytics still preserves hourly counts!
    const analyticsRes = await fetch(`${baseUrl}/api/projects/my-first-project/analytics?hours=24`, { headers });
    expect(((await analyticsRes.json()) as any).totalEvaluations).toBe(250);

    // 3. Insufficient granular telemetry (< minSampleSize=20) -> INSUFFICIENT_DATA, no rollback
    const now = Date.now();
    const insTele = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'hourly-rolling-flag',
        metricName: 'evaluation_error_rate',
        value: 0.9,
        sampleSize: 10,
        idempotencyKey: 'hourly-insuff-tele',
        windowStart: new Date(now - 20 * 60_000).toISOString(),
        windowEnd: new Date(now - 10 * 60_000).toISOString(),
      }),
    });
    expect(insTele.status).toBe(202);
    expect(((await insTele.json()) as any).guardrailsEvaluated[0].outcome).toBe('INSUFFICIENT_DATA');

    // Flag remains enabled across missing, partial-hourly, and insufficient granular checks!
    const midFlag = await (await fetch(`${baseUrl}/api/projects/my-first-project/flags/hourly-rolling-flag`, { headers })).json() as any;
    expect(midFlag.environments.production.enabled).toBe(true);
    expect(midFlag.environments.production.version).toBe(2);

    // 4. Verified granular telemetry completing minSampleSize inside rolling window triggers cleanly
    const fullTele = await fetch(`${baseUrl}/sdk/v1/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({
        flagKey: 'hourly-rolling-flag',
        metricName: 'evaluation_error_rate',
        value: 0.5,
        sampleSize: 20,
        idempotencyKey: 'hourly-valid-tele',
        windowStart: new Date(now - 5 * 60_000).toISOString(),
        windowEnd: new Date(now).toISOString(),
      }),
    });
    expect(fullTele.status).toBe(202);
    expect(((await fullTele.json()) as any).guardrailsEvaluated[0].outcome).toBe('TRIGGERED');

    const finalFlag = await prisma.flagEnvironmentConfig.findFirstOrThrow({
      where: { flag: { key: 'hourly-rolling-flag', project: { orgId: signup.organization.id } }, environment: { key: 'production' } },
    });
    expect(finalFlag.enabled).toBe(false);
  }, 25000);
});
