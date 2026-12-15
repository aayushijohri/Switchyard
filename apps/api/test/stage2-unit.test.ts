import { describe, it, expect } from 'vitest';
import {
  evaluateRollbackSafety,
  HistogramBucketsSchema,
} from '../src/modules/guardrails/guardrails.service.js';
import { hasAdminOrOwnerRole, requireRole } from '../src/lib/rbac.js';
import { ForbiddenError } from '../src/lib/errors.js';

describe('Stage 2 Unit Hardening — Rollback Exposure Safety, Histogram Validation & RBAC', () => {
  it('evaluateRollbackSafety refuses exposure-increasing or ambiguous rollbacks and accepts strictly safer targets', () => {
    const current50 = {
      enabled: true,
      config: {
        offVariant: 'false',
        rules: [],
        fallthrough: {
          type: 'rollout' as const,
          bucketBy: 'key',
          variations: [
            { variant: 'true', weight: 5000 },
            { variant: 'false', weight: 5000 },
          ],
        },
      },
    };

    // Rolling back from 50% -> 80% increases exposure -> REFUSE
    const unsafeIncrease = evaluateRollbackSafety(current50, {
      enabled: true,
      config: {
        ...current50.config,
        fallthrough: {
          type: 'rollout',
          bucketBy: 'key',
          variations: [
            { variant: 'true', weight: 8000 },
            { variant: 'false', weight: 2000 },
          ],
        },
      },
    });
    expect(unsafeIncrease.safe).toBe(false);

    // Rolling back from 50% -> 25% strictly reduces exposure -> SAFE
    const safeReduction = evaluateRollbackSafety(current50, {
      enabled: true,
      config: {
        ...current50.config,
        fallthrough: {
          type: 'rollout',
          bucketBy: 'key',
          variations: [
            { variant: 'true', weight: 2500 },
            { variant: 'false', weight: 7500 },
          ],
        },
      },
    });
    expect(safeReduction.safe).toBe(true);

    // Rolling back to disabled (enabled: false) -> SAFE (0% exposure)
    const safeDisable = evaluateRollbackSafety(current50, {
      enabled: false,
      config: current50.config,
    });
    expect(safeDisable.safe).toBe(true);
  });

  it('HistogramBucketsSchema validates alpha bounds and rejects invalid bucket keys', () => {
    expect(
      HistogramBucketsSchema.safeParse({ alpha: 0.02, buckets: { zero: 5, '10': 12 } }).success
    ).toBe(true);
    expect(
      HistogramBucketsSchema.safeParse({ alpha: 0.5, buckets: { zero: 1 } }).success
    ).toBe(false);
    expect(
      HistogramBucketsSchema.safeParse({ alpha: 0.02, buckets: { NaN: 1 } }).success
    ).toBe(false);
    expect(
      HistogramBucketsSchema.safeParse({ alpha: 0.02, buckets: { '999999': 1 } }).success
    ).toBe(false);
  });

  it('RBAC supports owner > admin > editor > viewer hierarchy cleanly', () => {
    expect(hasAdminOrOwnerRole('owner')).toBe(true);
    expect(hasAdminOrOwnerRole('admin')).toBe(true);
    expect(hasAdminOrOwnerRole('editor')).toBe(false);
    expect(hasAdminOrOwnerRole('viewer')).toBe(false);

    const check = (role: string, minRole: 'viewer' | 'editor' | 'admin' | 'owner') => {
      let passed = false;
      requireRole(minRole)({ role } as any, {} as any, () => {
        passed = true;
      });
      return passed;
    };

    expect(check('admin', 'editor')).toBe(true);
    expect(check('admin', 'admin')).toBe(true);
    expect(() => check('admin', 'owner')).toThrow(ForbiddenError);
    expect(() => check('editor', 'admin')).toThrow(ForbiddenError);
  });
});
