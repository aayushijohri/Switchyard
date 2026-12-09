import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/db.js';
import { SwitchyardClient } from '@switchyard/sdk-node';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

describe('Genuine End-to-End API and SDK Workflow (19-Step Verification)', () => {
  let server: Server;
  let baseUrl: string;
  let client: SwitchyardClient;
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
    if (client) {
      await client.close();
    }
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Clean up test entities in strict reverse dependency order
    for (const orgId of createdOrgIds) {
      try {
        const projects = await prisma.project.findMany({ where: { orgId } });
        const projectIds = projects.map((p) => p.id);

        const envs = await prisma.environment.findMany({ where: { projectId: { in: projectIds } } });
        const envIds = envs.map((e) => e.id);

        const flags = await prisma.flag.findMany({ where: { projectId: { in: projectIds } } });
        const flagIds = flags.map((f) => f.id);

        const configs = await prisma.flagEnvironmentConfig.findMany({
          where: { flagId: { in: flagIds } },
        });
        const configIds = configs.map((c) => c.id);

        await prisma.flagConfigRevision.deleteMany({ where: { flagEnvConfigId: { in: configIds } } });
        await prisma.auditLog.deleteMany({ where: { orgId } });
        await prisma.apiKey.deleteMany({ where: { environmentId: { in: envIds } } });
        await prisma.flagEnvironmentConfig.deleteMany({ where: { id: { in: configIds } } });
        await prisma.flag.deleteMany({ where: { id: { in: flagIds } } });
        await prisma.environment.deleteMany({ where: { id: { in: envIds } } });
        await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
        await prisma.membership.deleteMany({ where: { orgId } });
        await prisma.organization.deleteMany({ where: { id: orgId } });
      } catch (err) {
        console.warn(`[Cleanup Warning Org ${orgId}]:`, err);
      }
    }

    if (createdUserIds.length > 0) {
      try {
        await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      } catch (err) {
        console.warn('[Cleanup Warning Users]:', err);
      }
    }
  });

  it('Executes the genuine 19-step workflow against real Express API, PostgreSQL, and Node SDK', async () => {
    // -------------------------------------------------------------
    // Step 1: Register a new test user via real HTTP POST /api/auth/signup
    // -------------------------------------------------------------
    const testEmail = `e2e-user-${randomUUID().slice(0, 8)}@example.com`;
    const signupPayload = {
      name: 'E2E Testing Engineer',
      email: testEmail,
      password: 'StrongE2EPassword123!',
      orgName: 'E2E Corporation',
    };

    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(signupPayload),
    });
    expect(signupRes.status).toBe(201);
    const signupData = (await signupRes.json()) as any;
    expect(signupData.user.email).toBe(testEmail);
    expect(signupData.organization.id).toBeDefined();
    expect(signupData.accessToken).toBeDefined();

    createdOrgIds.push(signupData.organization.id);
    createdUserIds.push(signupData.user.id);

    // -------------------------------------------------------------
    // Step 2: Confirm user and organization persistence in PostgreSQL
    // -------------------------------------------------------------
    const dbUser = await prisma.user.findUnique({ where: { email: testEmail } });
    expect(dbUser).not.toBeNull();
    expect(dbUser?.name).toBe('E2E Testing Engineer');

    const dbOrg = await prisma.organization.findUnique({
      where: { id: signupData.organization.id },
    });
    expect(dbOrg).not.toBeNull();
    expect(dbOrg?.name).toBe('E2E Corporation');

    // -------------------------------------------------------------
    // Step 3: Authenticate the user via real HTTP POST /api/auth/login
    // -------------------------------------------------------------
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmail,
        password: 'StrongE2EPassword123!',
      }),
    });
    expect(loginRes.status).toBe(200);
    const loginData = (await loginRes.json()) as any;
    expect(loginData.accessToken).toBeDefined();
    const accessToken = loginData.accessToken as string;

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    };

    // -------------------------------------------------------------
    // Step 4: Create or access a project via real HTTP GET /api/projects
    // -------------------------------------------------------------
    const projectsRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'GET',
      headers: authHeaders,
    });
    expect(projectsRes.status).toBe(200);
    const projectsData = (await projectsRes.json()) as any;
    expect(projectsData.items.length).toBeGreaterThanOrEqual(1);
    const projectKey = projectsData.items[0].key;
    expect(projectKey).toBe('my-first-project');

    // -------------------------------------------------------------
    // Step 5: Create a boolean feature flag named `new-checkout`
    // -------------------------------------------------------------
    const flagKey = 'new-checkout';
    const createFlagRes = await fetch(`${baseUrl}/api/projects/${projectKey}/flags`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        key: flagKey,
        name: 'New 1-Click Checkout Flow',
        description: 'Testing live E2E rollout and kill switch',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      }),
    });
    expect(createFlagRes.status).toBe(201);
    const flagData = (await createFlagRes.json()) as any;
    expect(flagData.key).toBe(flagKey);

    // -------------------------------------------------------------
    // Step 6 & 7: Configure production environment with deterministic 25% rollout
    // -------------------------------------------------------------
    const config25Payload = {
      expectedVersion: 1,
      enabled: true,
      config: {
        offVariant: 'false',
        rules: [],
        fallthrough: {
          type: 'rollout',
          bucketBy: 'key',
          variations: [
            { variant: 'true', weight: 2500 },  // 25.00%
            { variant: 'false', weight: 7500 }, // 75.00%
          ],
        },
      },
      comment: 'Enable 25% production rollout',
    };

    const updateConfigRes = await fetch(
      `${baseUrl}/api/projects/${projectKey}/flags/${flagKey}/environments/production`,
      {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify(config25Payload),
      }
    );
    expect(updateConfigRes.status).toBe(200);
    const updatedConfigData = (await updateConfigRes.json()) as any;
    expect(updatedConfigData.version).toBe(2);
    expect(updatedConfigData.enabled).toBe(true);

    // -------------------------------------------------------------
    // Step 8: Generate a server SDK key through the real API
    // -------------------------------------------------------------
    const createKeyRes = await fetch(
      `${baseUrl}/api/projects/${projectKey}/environments/production/api-keys`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: 'E2E Production Server Key',
          type: 'server',
        }),
      }
    );
    expect(createKeyRes.status).toBe(201);
    const keyData = (await createKeyRes.json()) as any;
    expect(keyData.key.startsWith('sy_srv_')).toBe(true);
    const serverApiKey = keyData.key as string;

    // -------------------------------------------------------------
    // Step 9: Initialize the real Node.js SDK with that key
    // -------------------------------------------------------------
    client = new SwitchyardClient({
      apiKey: serverApiKey,
      baseUrl: baseUrl,
      pollIntervalMs: 10000,
    });

    // -------------------------------------------------------------
    // Step 10: Fetch a snapshot from the real API
    // -------------------------------------------------------------
    const isReady = await client.waitForReady({ timeoutMs: 5000 });
    expect(isReady).toBe(true);

    // -------------------------------------------------------------
    // Step 11: Evaluate multiple distinct user keys
    // -------------------------------------------------------------
    const testUsers = Array.from({ length: 1000 }, (_, i) => `customer_e2e_${i + 1}`);
    const evalAt25: Record<string, boolean> = {};
    let trueCountAt25 = 0;

    for (const userId of testUsers) {
      const isEnabled = client.isEnabled(flagKey, { key: userId }, false);
      evalAt25[userId] = isEnabled;
      if (isEnabled) {
        trueCountAt25++;
      }
    }

    // -------------------------------------------------------------
    // Step 12: Verify stable assignment and approximately correct distribution
    // -------------------------------------------------------------
    // Verify stability (re-evaluating all users yields exact identical results)
    for (const userId of testUsers.slice(0, 100)) {
      expect(client.isEnabled(flagKey, { key: userId }, false)).toBe(evalAt25[userId]);
    }

    // Verify ~25% distribution (with 1000 users, 21% - 29% acceptable tolerance)
    const pctAt25 = (trueCountAt25 / 1000) * 100;
    expect(pctAt25).toBeGreaterThan(21);
    expect(pctAt25).toBeLessThan(29);

    // -------------------------------------------------------------
    // Step 13: Increase rollout to 50% via real API
    // -------------------------------------------------------------
    const config50Payload = {
      expectedVersion: 2,
      enabled: true,
      config: {
        offVariant: 'false',
        rules: [],
        fallthrough: {
          type: 'rollout',
          bucketBy: 'key',
          variations: [
            { variant: 'true', weight: 5000 },  // 50.00%
            { variant: 'false', weight: 5000 }, // 50.00%
          ],
        },
      },
      comment: 'Ramp rollout to 50%',
    };

    const updateTo50Res = await fetch(
      `${baseUrl}/api/projects/${projectKey}/flags/${flagKey}/environments/production`,
      {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify(config50Payload),
      }
    );
    expect(updateTo50Res.status).toBe(200);

    // -------------------------------------------------------------
    // Step 14: Refresh the SDK snapshot from real API
    // -------------------------------------------------------------
    const refreshed50 = await client.fetchSnapshot();
    expect(refreshed50.ok).toBe(true);

    // -------------------------------------------------------------
    // Step 15: Verify monotonicity: previously included users remain included
    // -------------------------------------------------------------
    let trueCountAt50 = 0;
    for (const userId of testUsers) {
      const isEnabled = client.isEnabled(flagKey, { key: userId }, false);
      if (isEnabled) {
        trueCountAt50++;
      }

      // STRICT MONOTONICITY CHECK
      if (evalAt25[userId] === true) {
        expect(isEnabled).toBe(true);
      }
    }

    const pctAt50 = (trueCountAt50 / 1000) * 100;
    expect(pctAt50).toBeGreaterThan(45);
    expect(pctAt50).toBeLessThan(55);
    expect(trueCountAt50).toBeGreaterThan(trueCountAt25);

    // -------------------------------------------------------------
    // Step 16: Disable the flag (Kill Switch) via real API
    // -------------------------------------------------------------
    const toggleRes = await fetch(
      `${baseUrl}/api/projects/${projectKey}/flags/${flagKey}/environments/production/toggle`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          expectedVersion: 3,
          enabled: false,
          comment: 'Emergency kill switch activated',
        }),
      }
    );
    expect(toggleRes.status).toBe(200);

    // -------------------------------------------------------------
    // Step 17: Verify the kill switch returns the off variation
    // -------------------------------------------------------------
    const refreshedKill = await client.fetchSnapshot();
    expect(refreshedKill.ok).toBe(true);

    // With kill switch OFF, EVERY user evaluates to false (offVariant) with reason OFF
    for (const userId of testUsers.slice(0, 100)) {
      const res = client.evaluate(flagKey, { key: userId }, false);
      expect(res.value).toBe(false);
      expect(res.variant).toBe('false');
      expect(res.reason.kind).toBe('OFF');
    }

    // -------------------------------------------------------------
    // Step 18: Verify that the configuration change is recorded in the audit log
    // -------------------------------------------------------------
    const auditRes = await fetch(`${baseUrl}/api/audit`, {
      method: 'GET',
      headers: authHeaders,
    });
    expect(auditRes.status).toBe(200);
    const auditData = (await auditRes.json()) as any;
    expect(auditData.items.length).toBeGreaterThanOrEqual(3);

    const actionNames = auditData.items.map((i: any) => i.action);
    expect(actionNames).toContain('flag.created');
    expect(actionNames).toContain('flag.config.updated');
    expect(actionNames).toContain('apikey.created');

    // -------------------------------------------------------------
    // Step 19: Verify that an unauthorized organization cannot access another organization's data
    // -------------------------------------------------------------
    // Register Tenant Beta
    const tenantBetaEmail = `tenant-beta-${randomUUID().slice(0, 8)}@example.com`;
    const betaSignupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bob Beta',
        email: tenantBetaEmail,
        password: 'BetaPassword123!',
        orgName: 'Tenant Beta Corp',
      }),
    });
    expect(betaSignupRes.status).toBe(201);
    const betaData = (await betaSignupRes.json()) as any;
    createdOrgIds.push(betaData.organization.id);
    createdUserIds.push(betaData.user.id);

    const betaAuthHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${betaData.accessToken}`,
    };

    // Tenant Beta tries to access Tenant Alpha's flag `new-checkout`
    const unauthorizedAccessRes = await fetch(
      `${baseUrl}/api/projects/${projectKey}/flags/${flagKey}`,
      {
        method: 'GET',
        headers: betaAuthHeaders,
      }
    );

    // MUST return 404 Not Found (strictly preventing cross-tenant existence leakage)
    expect(unauthorizedAccessRes.status).toBe(404);

    // -------------------------------------------------------------
    // Step 20: Verify /api/auth/me returns identity & role
    // -------------------------------------------------------------
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      method: 'GET',
      headers: authHeaders,
    });
    expect(meRes.status).toBe(200);
    const meData = (await meRes.json()) as any;
    expect(meData.user.email).toBe(testEmail);
    expect(meData.role).toBe('owner');

    // -------------------------------------------------------------
    // Step 21: Verify refresh token rotation and logout
    // -------------------------------------------------------------
    const setCookieHeader = signupRes.headers.get('set-cookie');
    expect(setCookieHeader).toBeDefined();
    const cookieVal = setCookieHeader?.split(';')[0]; // switchyard_refresh_token=...

    const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieVal || '',
      },
    });
    expect(refreshRes.status).toBe(200);
    const refreshData = (await refreshRes.json()) as any;
    expect(refreshData.accessToken).toBeDefined();

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieVal || '',
      },
    });
    expect(logoutRes.status).toBe(204);
  }, 30000);
});
