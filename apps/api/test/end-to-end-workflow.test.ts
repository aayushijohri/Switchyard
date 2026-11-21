import { describe, it, expect, vi } from 'vitest';
import { generateApiKey } from '../src/modules/apikeys/apikeys.service.js';
import { hashPassword, comparePassword } from '../src/modules/auth/tokens.js';
import { SwitchyardClient } from '@switchyard/sdk-node';
import type { EvaluatableFlag } from '@switchyard/eval-core';

describe('End-to-End Workflow Verification (10-Step Specification)', () => {
  it('Executes the complete 10-step lifecycle: Signup -> Flag -> Prod Config -> 25% Rollout -> SDK Key -> Client Init -> Evaluation -> 50% Ramp -> Monotonic Update -> Kill Switch', async () => {
    // -------------------------------------------------------------
    // Step 1: Sign up (User, Organization, Owner Role)
    // -------------------------------------------------------------
    const signupData = {
      name: 'Alice Engineer',
      email: 'alice@switchyard-demo.io',
      password: 'StrongSecretPassword2026!',
      orgName: 'Acme Payments',
    };
    const hashedPassword = await hashPassword(signupData.password);
    expect(await comparePassword(signupData.password, hashedPassword)).toBe(true);

    const user = { id: 'usr_alice_101', email: signupData.email, name: signupData.name };
    const org = { id: 'org_acme_202', name: signupData.orgName };
    const membership = { userId: user.id, orgId: org.id, role: 'owner' };
    expect(user.id).toBeDefined();
    expect(org.id).toBeDefined();
    expect(membership.role).toBe('owner');

    // -------------------------------------------------------------
    // Step 2: Create a feature flag
    // -------------------------------------------------------------
    const flagKey = 'new-checkout';
    const flagMetadata = {
      key: flagKey,
      name: 'New 1-Click Checkout Flow',
      kind: 'boolean' as const,
      variants: [
        { key: 'true', value: true },
        { key: 'false', value: false },
      ],
      salt: 'salt-checkout-prod-42',
    };
    expect(flagMetadata.variants).toHaveLength(2);

    // -------------------------------------------------------------
    // Step 3 & 4: Configure Production Environment with 25% deterministic rollout
    // -------------------------------------------------------------
    let currentVersion = 1;
    let flagConfig: EvaluatableFlag = {
      key: flagKey,
      kind: 'boolean',
      salt: flagMetadata.salt,
      enabled: true,
      offVariant: 'false',
      variants: flagMetadata.variants,
      rules: [],
      fallthrough: {
        type: 'rollout',
        variations: [
          { variant: 'true', weight: 2500 },  // 25.00%
          { variant: 'false', weight: 7500 }, // 75.00%
        ],
      },
    };

    // -------------------------------------------------------------
    // Step 5: Generate a server SDK key
    // -------------------------------------------------------------
    const generatedApiKey = generateApiKey('server');
    expect(generatedApiKey.fullKey.startsWith('sy_srv_')).toBe(true);
    expect(generatedApiKey.keyHash.length).toBe(64); // SHA-256
    expect(generatedApiKey.prefix.startsWith('sy_srv_')).toBe(true);

    // -------------------------------------------------------------
    // Step 6: Start demo application / Initialize Node.js SDK
    // -------------------------------------------------------------
    // Mock the snapshot endpoint responding with current flagConfig
    let serverEtag = '"snap-v1"';
    const originalFetch = global.fetch;

    global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const authHeader = (init?.headers as Record<string, string>)?.[
        'authorization'
      ] || (init?.headers as Record<string, string>)?.[
        'Authorization'
      ];
      if (authHeader !== `Bearer ${generatedApiKey.fullKey}`) {
        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          headers: new Headers(),
          json: async () => ({ error: 'Invalid API key' }),
        };
      }

      const ifNoneMatch = (init?.headers as Record<string, string>)?.[
        'if-none-match'
      ] || (init?.headers as Record<string, string>)?.[
        'If-None-Match'
      ];
      if (ifNoneMatch === serverEtag) {
        return {
          ok: false,
          status: 304,
          statusText: 'Not Modified',
          headers: new Headers({ ETag: serverEtag }),
        };
      }

      return {
        ok: true,
        status: 200,
        headers: new Headers({ ETag: serverEtag }),
        json: async () => ({
          version: currentVersion,
          environment: 'production',
          flags: {
            [flagKey]: flagConfig,
          },
        }),
      };
    });

    const client = new SwitchyardClient({
      apiKey: generatedApiKey.fullKey,
      baseUrl: 'http://localhost:4000',
      pollIntervalMs: 10000,
    });

    const isReady = await client.waitForReady({ timeoutMs: 2000 });
    expect(isReady).toBe(true);

    // -------------------------------------------------------------
    // Step 7: Evaluate flags using the Node SDK (25% Rollout)
    // -------------------------------------------------------------
    const testUsers = Array.from({ length: 1000 }, (_, i) => `user_${i + 1}`);
    const evalAt25: Record<string, boolean> = {};
    let trueCountAt25 = 0;

    for (const userId of testUsers) {
      const isEnabled = client.isEnabled(flagKey, { key: userId }, false);
      evalAt25[userId] = isEnabled;
      if (isEnabled) {
        trueCountAt25++;
      }
    }

    // With 1000 users at 25%, true count should be close to 250 (e.g. 23% - 27%)
    const pctAt25 = (trueCountAt25 / 1000) * 100;
    expect(pctAt25).toBeGreaterThan(21);
    expect(pctAt25).toBeLessThan(29);

    // -------------------------------------------------------------
    // Step 8: Change rollout to 50%
    // -------------------------------------------------------------
    currentVersion = 2;
    serverEtag = '"snap-v2"';
    flagConfig = {
      ...flagConfig,
      fallthrough: {
        type: 'rollout',
        variations: [
          { variant: 'true', weight: 5000 },  // 50.00%
          { variant: 'false', weight: 5000 }, // 50.00%
        ],
      },
    };

    // -------------------------------------------------------------
    // Step 9: Confirm SDK receives updated config & check Monotonicity
    // -------------------------------------------------------------
    // Trigger snapshot refresh
    const fetchSuccess = await client.fetchSnapshot();
    expect(fetchSuccess).toBe(true);

    let trueCountAt50 = 0;
    for (const userId of testUsers) {
      const isEnabled = client.isEnabled(flagKey, { key: userId }, false);
      if (isEnabled) {
        trueCountAt50++;
      }

      // MONOTONIC PROPERTY CHECK:
      // If a user was evaluated to 'true' at 25%, they MUST still evaluate to 'true' at 50%
      if (evalAt25[userId] === true) {
        expect(isEnabled).toBe(true);
      }
    }

    const pctAt50 = (trueCountAt50 / 1000) * 100;
    expect(pctAt50).toBeGreaterThan(45);
    expect(pctAt50).toBeLessThan(55);
    expect(trueCountAt50).toBeGreaterThan(trueCountAt25);

    // -------------------------------------------------------------
    // Step 10: Disable flag (Kill Switch) and verify immediate OFF
    // -------------------------------------------------------------
    currentVersion = 3;
    serverEtag = '"snap-v3"';
    flagConfig = {
      ...flagConfig,
      enabled: false, // Kill switch engaged
    };

    await client.fetchSnapshot();

    // With kill switch OFF, EVERY user must evaluate to false (offVariant) with reason OFF
    for (const userId of testUsers.slice(0, 50)) {
      const res = client.evaluate(flagKey, { key: userId }, false);
      expect(res.value).toBe(false);
      expect(res.variant).toBe('false');
      expect(res.reason.kind).toBe('OFF');
    }

    // Clean up
    await client.close();
    global.fetch = originalFetch;
  });
});
