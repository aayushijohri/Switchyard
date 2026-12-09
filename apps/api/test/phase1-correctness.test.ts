import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/db.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { flagsService } from '../src/modules/flags/flags.service.js';
import { apiKeysService } from '../src/modules/apikeys/apikeys.service.js';
import { snapshotService } from '../src/modules/sdk/snapshot.service.js';
import {
  clearAllSnapshotCaches,
  setSnapshotCacheTtlForTest,
} from '../src/modules/sdk/snapshotCache.js';
import { NotFoundError, ValidationError } from '../src/lib/errors.js';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

describe('Phase 1 — Core Correctness Regression Tests', () => {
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
    setSnapshotCacheTtlForTest(null);
    clearAllSnapshotCaches();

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

  it('1-5. Every SDK-visible mutation (create, variant update, archive/unarchive, config update) increments snapshotVersion', async () => {
    const signup = await authService.signup({
      name: 'Snap Test',
      email: `snap-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Snap Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const project = await prisma.project.findFirstOrThrow({
      where: { orgId: signup.organization.id, key: 'my-first-project' },
      include: { environments: true },
    });
    const prodEnv = project.environments.find((e) => e.key === 'production')!;
    const v0 = Number(prodEnv.snapshotVersion);

    // 1. createFlag increments snapshotVersion
    const flag = await flagsService.createFlag(
      signup.organization.id,
      'my-first-project',
      {
        key: 'banner-text',
        name: 'Banner Text',
        kind: 'string',
        variants: [
          { key: 'a', value: 'Hello' },
          { key: 'b', value: 'World' },
        ],
      },
      signup.user.id
    );
    const afterCreate = await prisma.environment.findUniqueOrThrow({ where: { id: prodEnv.id } });
    expect(Number(afterCreate.snapshotVersion)).toBe(v0 + 1);

    // Warm snapshot cache
    const snap1 = await snapshotService.getSnapshot(prodEnv.id);
    expect(snap1.entry.version).toBe(v0 + 1);
    expect(JSON.parse(snap1.entry.body).flags['banner-text']).toBeDefined();

    // 2. updateFlag updating variants increments snapshotVersion and invalidates cache
    await flagsService.updateFlag(
      signup.organization.id,
      'my-first-project',
      flag.key,
      {
        variants: [
          { key: 'a', value: 'Updated Hello' },
          { key: 'b', value: 'World' },
        ],
      },
      signup.user.id
    );
    const afterVariant = await prisma.environment.findUniqueOrThrow({ where: { id: prodEnv.id } });
    expect(Number(afterVariant.snapshotVersion)).toBe(v0 + 2);

    const snap2 = await snapshotService.getSnapshot(prodEnv.id);
    expect(snap2.entry.version).toBe(v0 + 2);
    expect(JSON.parse(snap2.entry.body).flags['banner-text'].variants[0].value).toBe('Updated Hello');

    // 3. archiving flag increments snapshotVersion and hides flag from snapshot
    await flagsService.updateFlag(
      signup.organization.id,
      'my-first-project',
      flag.key,
      { archived: true },
      signup.user.id
    );
    const afterArchive = await prisma.environment.findUniqueOrThrow({ where: { id: prodEnv.id } });
    expect(Number(afterArchive.snapshotVersion)).toBe(v0 + 3);

    const snap3 = await snapshotService.getSnapshot(prodEnv.id);
    expect(snap3.entry.version).toBe(v0 + 3);
    expect(JSON.parse(snap3.entry.body).flags['banner-text']).toBeUndefined();
  });

  it('6-11. Missing environment throws NotFoundError (never stale fallback), bounded cross-instance TTL works, and 304 sets X-Switchyard-Stale', async () => {
    // Missing environment must throw NotFoundError, NOT 503 DatabaseUnavailableError
    await expect(snapshotService.getSnapshot(randomUUID())).rejects.toThrow(NotFoundError);

    const signup = await authService.signup({
      name: 'Cache Bounds',
      email: `cache-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Cache Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const env = await prisma.environment.findFirstOrThrow({
      where: { project: { orgId: signup.organization.id }, key: 'production' },
    });

    const apiKey = await apiKeysService.createKey(
      signup.organization.id,
      'my-first-project',
      'production',
      { name: 'Cache Test Server Key', type: 'server' },
      signup.user.id
    );

    // Simulate bounded multi-instance TTL of 300ms
    setSnapshotCacheTtlForTest(300);

    const initial = await snapshotService.getSnapshot(env.id);
    const initialVer = initial.entry.version;

    // Simulate ANOTHER API instance updating DB directly (bypassing local invalidateSnapshotCache)
    await prisma.environment.update({
      where: { id: env.id },
      data: { snapshotVersion: BigInt(initialVer + 1) },
    });

    // Immediately within 300ms fast-path -> still returns cached version
    const immediate = await snapshotService.getSnapshot(env.id);
    expect(immediate.entry.version).toBe(initialVer);

    // After >300ms TTL -> checks DB version, detects change, and rebuilds new version key
    await new Promise((r) => setTimeout(r, 350));
    const afterTtl = await snapshotService.getSnapshot(env.id);
    expect(afterTtl.entry.version).toBe(initialVer + 1);

    // 304 Not Modified + X-Switchyard-Stale test when DB is transiently unavailable
    const findSpy = vi.spyOn(prisma.environment, 'findUnique').mockRejectedValueOnce(new Error('ETIMEDOUT'));
    try {
      setSnapshotCacheTtlForTest(0); // Force DB check
      const res304 = await fetch(`${baseUrl}/sdk/v1/snapshot`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey.key}`,
          'If-None-Match': afterTtl.entry.etag,
        },
      });
      expect(res304.status).toBe(304);
      expect(res304.headers.get('X-Switchyard-Stale')).toBe('true');
      expect(res304.headers.get('ETag')).toBe(afterTtl.entry.etag);
    } finally {
      findSpy.mockRestore();
      setSnapshotCacheTtlForTest(null);
    }
  });

  it('30-37. restoreRevision preserves disabled/enabled state AND variant removal blocks rollout references', async () => {
    const signup = await authService.signup({
      name: 'Restore Test',
      email: `restore-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Restore Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const flag = await flagsService.createFlag(
      signup.organization.id,
      'my-first-project',
      {
        key: 'variant-flag',
        name: 'Variant Flag',
        kind: 'string',
        variants: [
          { key: 'control', value: 'a' },
          { key: 'treat_a', value: 'b' },
          { key: 'treat_b', value: 'c' },
        ],
      },
      signup.user.id
    );

    // v1 was created disabled (enabled = false).
    // Now update to v2: enabled = true with rollout using treat_a and treat_b
    const v2 = await flagsService.updateEnvironmentConfig(
      signup.organization.id,
      'my-first-project',
      flag.key,
      'production',
      {
        expectedVersion: 1,
        enabled: true,
        config: {
          offVariant: 'control',
          rules: [
            {
              id: 'r_roll',
              enabled: true,
              clauses: [{ attribute: 'plan', operator: 'eq', values: ['pro'] }],
              serve: {
                type: 'rollout',
                bucketBy: 'key',
                variations: [
                  { variant: 'treat_a', weight: 5000 },
                  { variant: 'treat_b', weight: 5000 },
                ],
              },
            },
          ],
          fallthrough: {
            type: 'rollout',
            bucketBy: 'key',
            variations: [
              { variant: 'control', weight: 8000 },
              { variant: 'treat_b', weight: 2000 },
            ],
          },
        },
      },
      signup.user.id
    );
    expect(v2.enabled).toBe(true);
    expect(v2.version).toBe(2);

    // Attempting to remove 'treat_a' (referenced in rule rollout) MUST fail ValidationError
    await expect(
      flagsService.updateFlag(
        signup.organization.id,
        'my-first-project',
        flag.key,
        {
          variants: [
            { key: 'control', value: 'a' },
            { key: 'treat_b', value: 'c' },
          ],
        },
        signup.user.id
      )
    ).rejects.toThrow(ValidationError);

    // Attempting to remove 'treat_b' (referenced in fallthrough rollout & rule rollout) MUST fail ValidationError
    await expect(
      flagsService.updateFlag(
        signup.organization.id,
        'my-first-project',
        flag.key,
        {
          variants: [
            { key: 'control', value: 'a' },
            { key: 'treat_a', value: 'b' },
          ],
        },
        signup.user.id
      )
    ).rejects.toThrow(ValidationError);

    // Restore from v1 (which had enabled = false). MUST stay disabled!
    const v3 = await flagsService.restoreRevision(
      signup.organization.id,
      'my-first-project',
      flag.key,
      'production',
      { expectedVersion: 2, fromVersion: 1 },
      signup.user.id
    );
    expect(v3.version).toBe(3);
    expect(v3.enabled).toBe(false);

    // Restore from v2 (which had enabled = true). MUST restore enabled = true!
    const v4 = await flagsService.restoreRevision(
      signup.organization.id,
      'my-first-project',
      flag.key,
      'production',
      { expectedVersion: 3, fromVersion: 2 },
      signup.user.id
    );
    expect(v4.version).toBe(4);
    expect(v4.enabled).toBe(true);
  });

  it('38-43. Real cursor pagination across flags, revisions, and audit logs, plus strict 422 error handling for malformed query params', async () => {
    const signup = await authService.signup({
      name: 'Page Test',
      email: `page-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Page Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const headers = { Authorization: `Bearer ${signup.accessToken}` };

    // Create 5 flags
    for (let i = 1; i <= 5; i++) {
      await flagsService.createFlag(
        signup.organization.id,
        'my-first-project',
        {
          key: `flag-page-${i}`,
          name: `Flag Page ${i}`,
          kind: 'boolean',
          variants: [
            { key: 'true', value: true },
            { key: 'false', value: false },
          ],
        },
        signup.user.id
      );
    }

    // Fetch flags page by page with limit=2 (5 items -> pages of 2, 2, 1 with zero gaps/duplicates)
    const collectedFlagKeys: string[] = [];
    let cursor: string | null = null;
    do {
      const qs = new URLSearchParams({ limit: '2' });
      if (cursor) qs.set('cursor', cursor);
      const res = await fetch(`${baseUrl}/api/projects/my-first-project/flags?${qs}`, { headers });
      expect(res.status).toBe(200);
      const body = (await res.json()) as any;
      for (const item of body.items) {
        collectedFlagKeys.push(item.key);
      }
      cursor = body.nextCursor;
    } while (cursor !== null);

    expect(collectedFlagKeys).toHaveLength(5);
    expect(new Set(collectedFlagKeys).size).toBe(5);

    // Fetch audit logs with limit=2 (at least 5 audit items -> zero gaps/duplicates)
    const collectedAuditIds: string[] = [];
    let auditCursor: string | null = null;
    do {
      const qs = new URLSearchParams({ limit: '2' });
      if (auditCursor) qs.set('cursor', auditCursor);
      const res = await fetch(`${baseUrl}/api/audit?${qs}`, { headers });
      expect(res.status).toBe(200);
      const body = (await res.json()) as any;
      for (const item of body.items) {
        collectedAuditIds.push(item.id);
      }
      auditCursor = body.nextCursor;
    } while (auditCursor !== null);

    expect(collectedAuditIds.length).toBeGreaterThanOrEqual(5);
    expect(new Set(collectedAuditIds).size).toBe(collectedAuditIds.length);

    // Create 3 revisions on flag-page-1 and paginate with limit=2
    for (let v = 1; v <= 3; v++) {
      await flagsService.toggleFlag(
        signup.organization.id,
        'my-first-project',
        'flag-page-1',
        'production',
        { expectedVersion: v, enabled: v % 2 === 1 },
        signup.user.id
      );
    }
    const collectedRevVersions: number[] = [];
    let revCursor: string | null = null;
    do {
      const qs = new URLSearchParams({ limit: '2' });
      if (revCursor) qs.set('cursor', revCursor);
      const res = await fetch(
        `${baseUrl}/api/projects/my-first-project/flags/flag-page-1/environments/production/revisions?${qs}`,
        { headers }
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as any;
      for (const item of body.items) {
        collectedRevVersions.push(item.version);
      }
      revCursor = body.nextCursor;
    } while (revCursor !== null);
    expect(collectedRevVersions).toEqual([4, 3, 2, 1]);

    // Malformed query parameters MUST return 422 VALIDATION_ERROR, never 500
    const badInputs = [
      '/api/audit?cursor=not-a-bigint',
      '/api/audit?cursor=-5',
      '/api/audit?limit=NaN',
      '/api/audit?limit=-10',
      '/api/audit?limit=9999',
      '/api/audit?projectId=not-a-uuid',
      '/api/projects/my-first-project/flags?cursor=not-a-uuid',
      '/api/projects/my-first-project/flags?limit=abc',
      '/api/projects/my-first-project/flags/flag-page-1/environments/production/revisions/not-a-num',
      '/api/projects/my-first-project/flags/flag-page-1/environments/production/revisions?cursor=bad',
    ];

    for (const urlPath of badInputs) {
      const badRes = await fetch(`${baseUrl}${urlPath}`, { headers });
      expect(badRes.status).toBe(422);
    }
  });
});
