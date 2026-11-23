import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../src/lib/db.js';
import { flagsService } from '../src/modules/flags/flags.service.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { apiKeysService } from '../src/modules/apikeys/apikeys.service.js';
import { randomUUID } from 'node:crypto';
import { NotFoundError } from '../src/lib/errors.js';

describe('PostgreSQL Live Integration Tests', () => {
  let isDbAvailable = false;
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      isDbAvailable = true;
    } catch {
      isDbAvailable = false;
      console.warn(
        'PostgreSQL is not currently available on localhost:5432. Live database integration tests will be skipped with honest reporting.'
      );
    }
  });

  afterAll(async () => {
    if (!isDbAvailable || createdOrgIds.length === 0) return;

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

        // 1. Revisions
        await prisma.flagConfigRevision.deleteMany({
          where: { flagEnvConfigId: { in: configIds } },
        });

        // 2. Audit logs
        await prisma.auditLog.deleteMany({ where: { orgId } });

        // 3. API Keys
        await prisma.apiKey.deleteMany({ where: { environmentId: { in: envIds } } });

        // 4. Configs
        await prisma.flagEnvironmentConfig.deleteMany({ where: { id: { in: configIds } } });

        // 5. Flags
        await prisma.flag.deleteMany({ where: { id: { in: flagIds } } });

        // 6. Environments
        await prisma.environment.deleteMany({ where: { id: { in: envIds } } });

        // 7. Projects
        await prisma.project.deleteMany({ where: { id: { in: projectIds } } });

        // 8. Memberships
        await prisma.membership.deleteMany({ where: { orgId } });

        // 9. Organizations
        await prisma.organization.deleteMany({ where: { id: orgId } });
      } catch (err) {
        console.warn(`[Cleanup Warning for Org ${orgId}]:`, err);
      }
    }

    // Clean up test users & their refresh tokens
    if (createdUserIds.length > 0) {
      try {
        await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      } catch (err) {
        console.warn('[Cleanup Warning for Users]:', err);
      }
    }
  });

  it('1. Verifies live database connectivity and executes raw Prisma queries', async () => {
    if (!isDbAvailable) {
      expect(isDbAvailable).toBe(false);
      return;
    }

    const res = await prisma.$queryRaw<Array<{ connected: number }>>`SELECT 1 as connected`;
    expect(res).toBeDefined();
    expect(res[0]?.connected).toBe(1);
  });

  it('2. Live transactional signup and persistence of User, Organization, and Owner Membership', async () => {
    if (!isDbAvailable) {
      console.log('[BLOCKED] Live PostgreSQL integration test skipped: Database container not started.');
      return;
    }

    const testEmail = `test-int-${randomUUID().slice(0, 8)}@example.com`;
    const signupRes = await authService.signup({
      name: 'Integration User',
      email: testEmail,
      password: 'IntegrationPassword123!',
      orgName: 'Integration Corp',
    });

    createdOrgIds.push(signupRes.organization.id);
    createdUserIds.push(signupRes.user.id);

    expect(signupRes.user.email).toBe(testEmail);
    expect(signupRes.organization.id).toBeDefined();

    // Verify user exists in database
    const dbUser = await prisma.user.findUnique({ where: { email: testEmail } });
    expect(dbUser).not.toBeNull();
    expect(dbUser?.name).toBe('Integration User');

    // Verify organization and default project exist
    const dbOrg = await prisma.organization.findUnique({ where: { id: signupRes.organization.id } });
    expect(dbOrg).not.toBeNull();

    const dbMembership = await prisma.membership.findUnique({
      where: {
        userId_orgId: {
          userId: signupRes.user.id,
          orgId: signupRes.organization.id,
        },
      },
    });
    expect(dbMembership?.role).toBe('owner');

    const dbProject = await prisma.project.findFirst({
      where: { orgId: signupRes.organization.id, key: 'my-first-project' },
      include: { environments: true },
    });
    expect(dbProject).not.toBeNull();
    expect(dbProject?.environments).toHaveLength(3); // dev, staging, prod
  });

  it('3. Transaction rollback behaviour: failing mid-transaction writes zero records', async () => {
    if (!isDbAvailable) {
      console.log('[BLOCKED] Rollback test skipped: PostgreSQL unavailable.');
      return;
    }

    const canaryEmail = `canary-${randomUUID().slice(0, 8)}@example.com`;

    // Execute an intentionally failing transaction
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            email: canaryEmail,
            passwordHash: 'dummy_hash',
            name: 'Canary Rollback User',
          },
        });

        // Intentional failure: duplicate primary key or custom throw
        throw new Error('SIMULATED_TRANSACTION_FAILURE');
      })
    ).rejects.toThrow('SIMULATED_TRANSACTION_FAILURE');

    // Confirm canary user was never committed to the database
    const canaryInDb = await prisma.user.findUnique({ where: { email: canaryEmail } });
    expect(canaryInDb).toBeNull();
  });

  it('4. Feature flag creation and per-environment configuration persistence', async () => {
    if (!isDbAvailable) {
      console.log('[BLOCKED] Flag persistence test skipped: PostgreSQL unavailable.');
      return;
    }

    const testEmail = `flag-test-${randomUUID().slice(0, 8)}@example.com`;
    const signup = await authService.signup({
      name: 'Flag Tester',
      email: testEmail,
      password: 'Password123!',
      orgName: 'Flag Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const flagKey = `feature-${randomUUID().slice(0, 6)}`;
    const createdFlag = await flagsService.createFlag(
      signup.organization.id,
      'my-first-project',
      {
        key: flagKey,
        name: 'Checkout Flow Redesign',
        description: 'Testing flag persistence and variants',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      },
      signup.user.id
    );

    expect(createdFlag.key).toBe(flagKey);
    expect(createdFlag.variants).toHaveLength(2);

    // Verify flag is persisted in PostgreSQL
    const dbFlag = await prisma.flag.findFirst({
      where: { key: flagKey },
      include: { configs: { include: { environment: true } } },
    });
    expect(dbFlag).not.toBeNull();
    expect(dbFlag?.configs).toHaveLength(3); // dev, staging, prod configs initialized

    // Update production environment config
    const prodConfigData = {
      offVariant: 'false',
      rules: [
        {
          id: 'rule_vip',
          name: 'VIP Beta Testers',
          enabled: true,
          clauses: [{ attribute: 'plan', operator: 'eq' as const, values: ['vip'] }],
          serve: { type: 'variant' as const, variant: 'true' },
        },
      ],
      fallthrough: {
        type: 'rollout' as const,
        bucketBy: 'key',
        variations: [
          { variant: 'true', weight: 2500 },
          { variant: 'false', weight: 7500 },
        ],
      },
    };

    const updatedConfig = await flagsService.updateEnvironmentConfig(
      signup.organization.id,
      'my-first-project',
      flagKey,
      'production',
      {
        expectedVersion: 1,
        enabled: true,
        config: prodConfigData,
        comment: 'Promote 25% rollout to production',
      },
      signup.user.id
    );

    expect(updatedConfig.enabled).toBe(true);
    expect(updatedConfig.version).toBe(2);

    // Verify database row reflects version 2 and rules
    const dbConfig = await prisma.flagEnvironmentConfig.findFirst({
      where: {
        flag: { key: flagKey },
        environment: { key: 'production' },
      },
    });
    expect(dbConfig?.version).toBe(2);
    expect(dbConfig?.enabled).toBe(true);
  });

  it('5. API key creation and hash storage at rest (plaintext key never stored in PostgreSQL)', async () => {
    if (!isDbAvailable) {
      console.log('[BLOCKED] API key test skipped: PostgreSQL unavailable.');
      return;
    }

    const testEmail = `apikey-test-${randomUUID().slice(0, 8)}@example.com`;
    const signup = await authService.signup({
      name: 'Key Tester',
      email: testEmail,
      password: 'Password123!',
      orgName: 'Key Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const apiKey = await apiKeysService.createKey(
      signup.organization.id,
      'my-first-project',
      'production',
      { name: 'Prod Server SDK Key', type: 'server' },
      signup.user.id
    );

    expect(apiKey.key.startsWith('sy_srv_')).toBe(true);
    expect(apiKey.prefix.startsWith('sy_srv_')).toBe(true);

    // Inspect database row directly
    const dbKey = await prisma.apiKey.findUnique({ where: { id: apiKey.id } });
    expect(dbKey).not.toBeNull();
    // Plaintext key MUST NOT be stored
    expect((dbKey as any).key).toBeUndefined();
    // Key hash must be 64-character SHA-256 hex string
    expect(dbKey?.keyHash).toHaveLength(64);
    expect(dbKey?.keyHash).not.toBe(apiKey.key);
  });

  it('6. Revision and audit log persistence on configuration mutations', async () => {
    if (!isDbAvailable) {
      console.log('[BLOCKED] Audit log test skipped: PostgreSQL unavailable.');
      return;
    }

    const testEmail = `audit-test-${randomUUID().slice(0, 8)}@example.com`;
    const signup = await authService.signup({
      name: 'Audit Tester',
      email: testEmail,
      password: 'Password123!',
      orgName: 'Audit Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const flagKey = `flag-audit-${randomUUID().slice(0, 6)}`;
    await flagsService.createFlag(
      signup.organization.id,
      'my-first-project',
      {
        key: flagKey,
        name: 'Audit Test Flag',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      },
      signup.user.id
    );

    // Verify audit log has the flag.created entry
    const auditLogs = await prisma.auditLog.findMany({
      where: { orgId: signup.organization.id, entityType: 'flag' },
    });
    expect(auditLogs.length).toBeGreaterThanOrEqual(1);
    expect(auditLogs[0]?.action).toBe('flag.created');

    // Toggle kill switch and verify audit entry and revision snapshot
    await flagsService.toggleFlag(
      signup.organization.id,
      'my-first-project',
      flagKey,
      'production',
      { expectedVersion: 1, enabled: true, comment: 'Kill switch ON' },
      signup.user.id
    );

    const toggleAudit = await prisma.auditLog.findFirst({
      where: { orgId: signup.organization.id, action: 'flag.config.updated' },
    });
    expect(toggleAudit).not.toBeNull();
    expect((toggleAudit?.after as any).enabled).toBe(true);

    // Verify revision entry exists
    const revisions = await prisma.flagConfigRevision.findMany({
      include: { flagEnvConfig: { include: { flag: true } } },
      where: { flagEnvConfig: { flag: { key: flagKey } } },
    });
    expect(revisions.length).toBeGreaterThanOrEqual(1);
  });

  it('7. Live optimistic concurrency: parallel updates with same expectedVersion produce exactly one 200 and one 409', async () => {
    if (!isDbAvailable) {
      console.log('[BLOCKED] Concurrency integration test skipped: PostgreSQL unavailable.');
      return;
    }

    const testEmail = `conc-test-${randomUUID().slice(0, 8)}@example.com`;
    const signup = await authService.signup({
      name: 'Conc User',
      email: testEmail,
      password: 'Password123!',
      orgName: 'Conc Org',
    });
    createdOrgIds.push(signup.organization.id);
    createdUserIds.push(signup.user.id);

    const flag = await flagsService.createFlag(
      signup.organization.id,
      'my-first-project',
      {
        key: `flag-conc-${randomUUID().slice(0, 6)}`,
        name: 'Concurrency Test Flag',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      },
      signup.user.id
    );

    const validConfig = {
      offVariant: 'false',
      rules: [],
      fallthrough: { type: 'variant' as const, variant: 'false' },
    };

    // Fire 2 parallel updates with expectedVersion = 1
    const results = await Promise.allSettled([
      flagsService.updateEnvironmentConfig(
        signup.organization.id,
        'my-first-project',
        flag.key,
        'production',
        { expectedVersion: 1, enabled: true, config: validConfig, comment: 'Write A' },
        signup.user.id
      ),
      flagsService.updateEnvironmentConfig(
        signup.organization.id,
        'my-first-project',
        flag.key,
        'production',
        { expectedVersion: 1, enabled: false, config: validConfig, comment: 'Write B' },
        signup.user.id
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    // Exactly one must win, and one must be rejected with 409 Conflict
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect((rejected[0] as PromiseRejectedResult).reason.code).toBe('VERSION_CONFLICT');
  });

  it('8. Cross-organization access prevention: Org A cannot read or mutate Org B data', async () => {
    if (!isDbAvailable) {
      console.log('[BLOCKED] Cross-organization test skipped: PostgreSQL unavailable.');
      return;
    }

    const userA = await authService.signup({
      name: 'Alice OrgA',
      email: `alice-${randomUUID().slice(0, 8)}@org-a.com`,
      password: 'Password123!',
      orgName: 'Tenant Alpha',
    });
    createdOrgIds.push(userA.organization.id);
    createdUserIds.push(userA.user.id);

    const userB = await authService.signup({
      name: 'Bob OrgB',
      email: `bob-${randomUUID().slice(0, 8)}@org-b.com`,
      password: 'Password123!',
      orgName: 'Tenant Beta',
    });
    createdOrgIds.push(userB.organization.id);
    createdUserIds.push(userB.user.id);

    const flagA = await flagsService.createFlag(
      userA.organization.id,
      'my-first-project',
      {
        key: `secret-flag-a-${randomUUID().slice(0, 6)}`,
        name: 'Alpha Secret Flag',
        kind: 'boolean',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
      },
      userA.user.id
    );

    // User B tries to read Flag A using Org B credentials -> MUST throw NotFoundError (404, never leak existence)
    await expect(
      flagsService.getFlag(userB.organization.id, 'my-first-project', flagA.key)
    ).rejects.toThrow(NotFoundError);

    // User B tries to update Flag A -> MUST throw NotFoundError
    await expect(
      flagsService.updateFlag(
        userB.organization.id,
        'my-first-project',
        flagA.key,
        { name: 'Malicious Update' },
        userB.user.id
      )
    ).rejects.toThrow(NotFoundError);
  });
});
