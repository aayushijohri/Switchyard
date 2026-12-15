import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import os from 'node:os';

/**
 * Real HTTP Evaluation & Snapshot Load Test (Item AB).
 *
 * Usage:
 *   SWITCHYARD_BASE_URL=http://127.0.0.1:4000 SWITCHYARD_SERVER_KEY=sy_srv_... node scripts/load-test.mjs
 *
 * Or pass --self-test to boot a local Express instance against PostgreSQL (requires DATABASE_URL & JWT secrets),
 * provision a temporary project + flag + keys, benchmark real HTTP requests, and clean up.
 */

const SNAPSHOT_REQUESTS = Number(process.env.LOAD_TEST_SNAPSHOT_REQUESTS || 250);
const EVALUATE_REQUESTS = Number(process.env.LOAD_TEST_EVALUATE_REQUESTS || 250);
const CONCURRENCY = Number(process.env.LOAD_TEST_CONCURRENCY || 10);
const SELF_TEST = process.argv.includes('--self-test');

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return Number(sorted[idx].toFixed(2));
}

async function runHttpBatch({ label, url, method, headers, body, totalRequests, concurrency }) {
  const latenciesMs = [];
  let okCount = 0;
  let errorCount = 0;
  let nextIndex = 0;

  const startedAt = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= totalRequests) break;
      const t0 = performance.now();
      try {
        const res = await fetch(url, {
          method,
          headers,
          body: typeof body === 'function' ? body(idx) : body,
        });
        await res.arrayBuffer();
        const elapsed = performance.now() - t0;
        latenciesMs.push(elapsed);
        if (res.ok) okCount++;
        else errorCount++;
      } catch {
        latenciesMs.push(performance.now() - t0);
        errorCount++;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const totalElapsedMs = performance.now() - startedAt;
  const sorted = latenciesMs.sort((a, b) => a - b);
  const meanMs = sorted.length > 0 ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;

  return {
    kind: 'real_http_load_test',
    label,
    totalRequests,
    concurrency,
    okCount,
    errorCount,
    errorRate: Number((errorCount / Math.max(1, totalRequests)).toFixed(4)),
    totalElapsedMs: Number(totalElapsedMs.toFixed(2)),
    throughputRps: Number(((okCount / totalElapsedMs) * 1000).toFixed(1)),
    latencyMs: {
      mean: Number(meanMs.toFixed(2)),
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      max: percentile(sorted, 1.0),
    },
  };
}

async function main() {
  let baseUrl = process.env.SWITCHYARD_BASE_URL || '';
  let serverKey = process.env.SWITCHYARD_SERVER_KEY || '';
  let clientKey = process.env.SWITCHYARD_CLIENT_KEY || '';

  let cleanupFn = null;

  if (SELF_TEST) {
    const { createApp } = await import('../apps/api/dist/app.js');
    const { authService } = await import('../apps/api/dist/modules/auth/auth.service.js');
    const { flagsService } = await import('../apps/api/dist/modules/flags/flags.service.js');
    const { apiKeysService } = await import('../apps/api/dist/modules/apikeys/apikeys.service.js');
    const { prisma } = await import('../apps/api/dist/lib/db.js');

    const app = createApp();
    let server;
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const signup = await authService.signup({
      name: 'Load Test Owner',
      email: `load-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Load Test Org',
    });

    await flagsService.createFlag(
      signup.organization.id,
      'my-first-project',
      {
        name: 'Load Test Flag',
        key: 'load-test-flag',
        kind: 'boolean',
        clientVisible: true,
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      },
      signup.user.id
    );

    const cfg = await prisma.flagEnvironmentConfig.findFirstOrThrow({
      where: {
        flag: { key: 'load-test-flag', project: { orgId: signup.organization.id } },
        environment: { key: 'development' },
      },
    });
    await flagsService.updateEnvironmentConfig(
      signup.organization.id,
      'my-first-project',
      'load-test-flag',
      'development',
      {
        expectedVersion: cfg.version,
        enabled: true,
        config: {
          offVariant: 'false',
          fallthrough: {
            type: 'rollout',
            variations: [
              { variant: 'true', weight: 5000 },
              { variant: 'false', weight: 5000 },
            ],
          },
          rules: [],
        },
        comment: 'Load test rollout',
      },
      signup.user.id
    );

    const srv = await apiKeysService.createKey(
      signup.organization.id,
      'my-first-project',
      'development',
      { name: 'load-srv', type: 'server' },
      signup.user.id
    );
    const cli = await apiKeysService.createKey(
      signup.organization.id,
      'my-first-project',
      'development',
      { name: 'load-cli', type: 'client' },
      signup.user.id
    );
    serverKey = srv.key;
    clientKey = cli.key;

    cleanupFn = async () => {
      await new Promise((resolve) => server.close(() => resolve()));
      // Allow background fire-and-forget remote evaluation analytics writes to finish before cleanup
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL switchyard.test_cleanup = 'true'`);
        await tx.flagEvaluationActivity.deleteMany({ where: { environment: { project: { orgId: signup.organization.id } } } });
        await tx.evaluationCount.deleteMany({ where: { environment: { project: { orgId: signup.organization.id } } } });
        await tx.flagConfigRevision.deleteMany({ where: { flagEnvConfig: { flag: { project: { orgId: signup.organization.id } } } } });
        await tx.flagEnvironmentConfig.deleteMany({ where: { flag: { project: { orgId: signup.organization.id } } } });
        await tx.flag.deleteMany({ where: { project: { orgId: signup.organization.id } } });
        await tx.apiKey.deleteMany({ where: { environment: { project: { orgId: signup.organization.id } } } });
        await tx.auditLog.deleteMany({ where: { orgId: signup.organization.id } });
        await tx.environment.deleteMany({ where: { project: { orgId: signup.organization.id } } });
        await tx.project.deleteMany({ where: { orgId: signup.organization.id } });
        await tx.membership.deleteMany({ where: { orgId: signup.organization.id } });
        await tx.organization.deleteMany({ where: { id: signup.organization.id } });
      });
      await prisma.refreshToken.deleteMany({ where: { userId: signup.user.id } });
      await prisma.user.deleteMany({ where: { id: signup.user.id } });
      await prisma.$disconnect();
    };
  }

  if (!baseUrl || (!serverKey && !clientKey)) {
    console.error(
      'Set SWITCHYARD_BASE_URL and SWITCHYARD_SERVER_KEY / SWITCHYARD_CLIENT_KEY, or run with --self-test against PostgreSQL.'
    );
    process.exit(1);
  }

  try {
    const results = [];

    if (serverKey) {
      results.push(
        await runHttpBatch({
          label: 'GET /sdk/v1/snapshot (server SDK key, warmed snapshot cache)',
          url: `${baseUrl}/sdk/v1/snapshot`,
          method: 'GET',
          headers: { Authorization: `Bearer ${serverKey}` },
          totalRequests: SNAPSHOT_REQUESTS,
          concurrency: CONCURRENCY,
        })
      );
    }

    if (clientKey) {
      results.push(
        await runHttpBatch({
          label: 'POST /sdk/v1/evaluate (client SDK key remote evaluation)',
          url: `${baseUrl}/sdk/v1/evaluate`,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${clientKey}`,
          },
          body: (i) => JSON.stringify({ context: { key: `load-user-${i}` } }),
          totalRequests: EVALUATE_REQUESTS,
          concurrency: CONCURRENCY,
        })
      );
    }

    console.log(
      JSON.stringify(
        {
          kind: 'real_http_load_test',
          baseUrl,
          runtime: {
            nodeVersion: process.version,
            platform: `${os.platform()} ${os.arch()}`,
            cpuModel: os.cpus()[0]?.model || 'unknown',
            cpuCount: os.cpus().length,
          },
          results,
        },
        null,
        2
      )
    );
  } finally {
    if (cleanupFn) {
      await cleanupFn();
    }
  }
}

main().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
