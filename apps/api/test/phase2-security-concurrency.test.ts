import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/db.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { orgsService } from '../src/modules/orgs/orgs.service.js';
import {
  apiKeysService,
  clearApiKeyCaches,
  setApiKeyCacheTtlForTest,
} from '../src/modules/apikeys/apikeys.service.js';
import { sanitizeAuditData, auditService } from '../src/modules/audit/audit.service.js';
import {
  clearRateLimitMap,
  createRateLimiter,
  getRateLimitMapSize,
} from '../src/lib/rateLimiter.js';
import { hashPassword } from '../src/modules/auth/tokens.js';
import { ConflictError, UnauthenticatedError } from '../src/lib/errors.js';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

describe('Phase 2 — Security & Concurrency Tests', () => {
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
    setApiKeyCacheTtlForTest(null);
    clearApiKeyCaches();
    clearRateLimitMap();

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

  it('44-46. Concurrent refresh requests cannot both rotate the same refresh token', async () => {
    const signup = await authService.signup({
      name: 'Refresh Race',
      email: `race-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Race Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const results = await Promise.allSettled([
      authService.refresh(signup.refreshToken),
      authService.refresh(signup.refreshToken),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(UnauthenticatedError);

    // Reuse detection must also revoke the newly minted token in that family!
    const winnerNewToken = (fulfilled[0] as PromiseFulfilledResult<{ accessToken: string; refreshToken: string }>).value
      .refreshToken;
    await expect(authService.refresh(winnerNewToken)).rejects.toThrow(UnauthenticatedError);
  });

  it('47-49. Demoted or removed memberships immediately lose privileges on existing valid JWTs', async () => {
    const owner = await authService.signup({
      name: 'Owner Fresh',
      email: `owner-fresh-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Freshness Org',
    });
    createdOrgIds.push(owner.organization.id);
    createdUserIds.push(owner.user.id);

    // Create a second user added as editor
    const editorUser = await prisma.user.create({
      data: {
        name: 'Editor Fresh',
        email: `editor-fresh-${randomUUID().slice(0, 8)}@example.com`,
        passwordHash: await hashPassword('StrongPassword123!'),
      },
    });
    createdUserIds.push(editorUser.id);

    const editorMembership = await prisma.membership.create({
      data: {
        userId: editorUser.id,
        orgId: owner.organization.id,
        role: 'editor',
      },
    });

    const editorLogin = await authService.login({
      email: editorUser.email,
      password: 'StrongPassword123!',
    });
    const editorHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${editorLogin.accessToken}`,
    };

    // Editor can create a flag initially
    const createBeforeRes = await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify({
        key: 'editor-flag-1',
        name: 'Editor Flag 1',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      }),
    });
    expect(createBeforeRes.status).toBe(201);

    // Owner demotes editor -> viewer
    await orgsService.updateMemberRole(owner.organization.id, editorMembership.id, 'viewer', owner.user.id);

    // Existing JWT (which still claims role='editor') MUST immediately receive 403 Forbidden!
    const createAfterDemoteRes = await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify({
        key: 'editor-flag-2',
        name: 'Editor Flag 2',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      }),
    });
    expect(createAfterDemoteRes.status).toBe(403);

    // Owner removes the member completely
    await orgsService.removeMember(owner.organization.id, editorMembership.id, owner.user.id);

    // Existing JWT MUST immediately fail with 401 MEMBERSHIP_REVOKED even on viewer read endpoints
    const readAfterRemoveRes = await fetch(`${baseUrl}/api/projects/my-first-project/flags`, {
      method: 'GET',
      headers: editorHeaders,
    });
    expect(readAfterRemoveRes.status).toBe(401);
  });

  it('50-52. Concurrent owner demotions/removals cannot leave an organization without an owner', async () => {
    const owner1 = await authService.signup({
      name: 'Owner One',
      email: `owner1-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'LastOwner Org',
    });
    createdOrgIds.push(owner1.organization.id);
    createdUserIds.push(owner1.user.id);

    const owner2User = await prisma.user.create({
      data: {
        name: 'Owner Two',
        email: `owner2-${randomUUID().slice(0, 8)}@example.com`,
        passwordHash: await hashPassword('StrongPassword123!'),
      },
    });
    createdUserIds.push(owner2User.id);

    const m1 = await prisma.membership.findUniqueOrThrow({
      where: { userId_orgId: { userId: owner1.user.id, orgId: owner1.organization.id } },
    });
    const m2 = await prisma.membership.create({
      data: {
        userId: owner2User.id,
        orgId: owner1.organization.id,
        role: 'owner',
      },
    });

    // Simultaneously attempt to demote BOTH owners to 'viewer'
    const results = await Promise.allSettled([
      orgsService.updateMemberRole(owner1.organization.id, m1.id, 'viewer', owner1.user.id),
      orgsService.updateMemberRole(owner1.organization.id, m2.id, 'viewer', owner1.user.id),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);

    const remainingOwners = await prisma.membership.count({
      where: { orgId: owner1.organization.id, role: 'owner' },
    });
    expect(remainingOwners).toBe(1);
  });

  it('53-56. Revoked API keys propagate within documented bounded TTL even across separate instances', async () => {
    const signup = await authService.signup({
      name: 'Key Cache',
      email: `keycache-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'KeyCache Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const createdKey = await apiKeysService.createKey(
      signup.organization.id,
      'my-first-project',
      'production',
      { name: 'Bounded Cache Key', type: 'server' },
      signup.user.id
    );

    setApiKeyCacheTtlForTest(60);

    // Warm key cache
    const validAuth = await apiKeysService.authenticateSdkKey(createdKey.key);
    expect(validAuth.id).toBe(createdKey.id);

    // Simulate revocation on a DIFFERENT API instance (DB updated without touching this instance's cache)
    await prisma.apiKey.update({
      where: { id: createdKey.id },
      data: { revokedAt: new Date() },
    });

    // Wait past bounded TTL (60ms) -> cache expires -> DB checked -> immediately rejected
    await new Promise((r) => setTimeout(r, 80));
    await expect(apiKeysService.authenticateSdkKey(createdKey.key)).rejects.toThrow(UnauthenticatedError);
    setApiKeyCacheTtlForTest(null);
  });

  it('57-59 & 74. Rate limiter bounds memory under high cardinality and X-Request-Id rejects invalid values', async () => {
    clearRateLimitMap();
    const boundedLimiter = createRateLimiter({ windowMs: 60000, max: 5, maxEntries: 3 });

    const noopRes: any = { setHeader: () => {} };
    const noopNext = () => {};
    for (let i = 1; i <= 5; i++) {
      boundedLimiter(
        { ip: `10.0.0.${i}`, baseUrl: '/test', headers: { 'x-test-rate-limit': 'true' } } as any,
        noopRes,
        noopNext
      );
    }
    expect(getRateLimitMapSize()).toBe(3);

    // Invalid X-Request-Id (too short / script injection / newline) is replaced by server-generated req_...
    const badReqIdRes = await fetch(`${baseUrl}/healthz`, {
      headers: { 'X-Request-Id': '<script>bad</script>' },
    });
    expect(badReqIdRes.status).toBe(200);
    expect(badReqIdRes.headers.get('x-request-id')).toMatch(/^req_[0-9a-f]+$/);
  });

  it('62-67. Audit sanitizer redacts expanded secret keys, formats Dates as ISO, and preserves false/0/null', async () => {
    const signup = await authService.signup({
      name: 'Audit Test',
      email: `audit2-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'Audit2 Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const sampleDate = new Date('2026-12-01T10:00:00.000Z');
    const cleaned = sanitizeAuditData({
      accessToken: 'jwt-secret-value',
      refresh_token: 'refresh-secret-value',
      authorization: 'Bearer abc',
      nested: {
        clientSecret: 's3cr3t',
        updatedAt: sampleDate,
        enabled: false,
        weight: 0,
        note: null,
        emptyStr: '',
      },
    }) as any;

    expect(cleaned.accessToken).toBe('[REDACTED]');
    expect(cleaned.refresh_token).toBe('[REDACTED]');
    expect(cleaned.authorization).toBe('[REDACTED]');
    expect(cleaned.nested.clientSecret).toBe('[REDACTED]');
    expect(cleaned.nested.updatedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(cleaned.nested.enabled).toBe(false);
    expect(cleaned.nested.weight).toBe(0);
    expect(cleaned.nested.note).toBeNull();
    expect(cleaned.nested.emptyStr).toBe('');

    // Verify top-level falsy values `false` and `0` are preserved when persisted through AuditService.record
    await prisma.$transaction(async (tx) => {
      await auditService.record(tx, {
        orgId: signup.organization.id,
        actorUserId: signup.user.id,
        action: 'test.falsy',
        entityType: 'flag',
        entityId: 'f1',
        before: false,
        after: 0,
      });
    });

    const recorded = await prisma.auditLog.findFirstOrThrow({
      where: { orgId: signup.organization.id, action: 'test.falsy' },
    });
    expect(recorded.before).toBe(false);
    expect(recorded.after).toBe(0);
  });

  it('72-73. Client API keys cannot access /sdk/v1/snapshot and can safely call /sdk/v1/evaluate without leaking rules', async () => {
    const signup = await authService.signup({
      name: 'ClientKey Test',
      email: `clikey-${randomUUID().slice(0, 8)}@example.com`,
      password: 'StrongPassword123!',
      orgName: 'CliKey Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const cliKey = await apiKeysService.createKey(
      signup.organization.id,
      'my-first-project',
      'production',
      { name: 'Browser Key', type: 'client' },
      signup.user.id
    );

    const snapRes = await fetch(`${baseUrl}/sdk/v1/snapshot`, {
      headers: { Authorization: `Bearer ${cliKey.key}` },
    });
    expect(snapRes.status).toBe(403);

    const evalRes = await fetch(`${baseUrl}/sdk/v1/evaluate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cliKey.key}`,
      },
      body: JSON.stringify({ context: { key: 'browser-user-1' } }),
    });
    expect(evalRes.status).toBe(200);
    const evalJson = (await evalRes.json()) as any;
    expect(evalJson.flags).toBeDefined();
  });
});
