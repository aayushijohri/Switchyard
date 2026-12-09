import { describe, it, expect } from 'vitest';
import {
  signAccessToken,
  verifyAccessToken,
  hashPassword,
  comparePassword,
  generateRefreshTokenString,
  hashRefreshToken,
} from '../src/modules/auth/tokens.js';
import { requireRole } from '../src/lib/rbac.js';
import { sanitizeAuditData } from '../src/modules/audit/audit.service.js';
import { ForbiddenError, UnauthenticatedError, RateLimitedError } from '../src/lib/errors.js';
import { createRateLimiter } from '../src/lib/rateLimiter.js';

describe('Auth Tokens & Cryptography (tokens.ts)', () => {
  it('Signs and verifies 15-minute access JWT with sub, org, and role', () => {
    const payload = { sub: 'u-123', org: 'o-456', role: 'editor' };
    const token = signAccessToken(payload);
    expect(typeof token).toBe('string');

    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe('u-123');
    expect(decoded.org).toBe('o-456');
    expect(decoded.role).toBe('editor');
  });

  it('Bcrypt password hashing and verification', async () => {
    const password = 'mySecretPassword123!';
    const hash = await hashPassword(password);
    expect(hash).not.toBe(password);
    expect(hash.startsWith('$2')).toBe(true); // Bcrypt prefix

    const isMatch = await comparePassword(password, hash);
    expect(isMatch).toBe(true);

    const wrongMatch = await comparePassword('wrongPass', hash);
    expect(wrongMatch).toBe(false);
  }, 15000);

  it('Refresh token generation and SHA-256 hashing', () => {
    const token1 = generateRefreshTokenString();
    const token2 = generateRefreshTokenString();
    expect(token1).not.toBe(token2);
    expect(token1.length).toBe(64); // 32 bytes in hex = 64 hex chars

    const hash1 = hashRefreshToken(token1);
    const hash2 = hashRefreshToken(token1);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(token1);
  });
});

describe('Role-Based Access Control (rbac.ts)', () => {
  const runRbacMiddleware = (role: string | undefined, minRole: 'viewer' | 'editor' | 'owner') => {
    const middleware = requireRole(minRole);
    const req: any = { role };
    const res: any = {};
    let nextCalled = false;
    middleware(req, res, () => {
      nextCalled = true;
    });
    return nextCalled;
  };

  it('Table-driven RBAC enforcement across all roles', () => {
    // Unauthenticated
    expect(() => runRbacMiddleware(undefined, 'viewer')).toThrow(UnauthenticatedError);

    // requireRole('viewer')
    expect(runRbacMiddleware('viewer', 'viewer')).toBe(true);
    expect(runRbacMiddleware('editor', 'viewer')).toBe(true);
    expect(runRbacMiddleware('owner', 'viewer')).toBe(true);

    // requireRole('editor')
    expect(() => runRbacMiddleware('viewer', 'editor')).toThrow(ForbiddenError);
    expect(runRbacMiddleware('editor', 'editor')).toBe(true);
    expect(runRbacMiddleware('owner', 'editor')).toBe(true);

    // requireRole('owner')
    expect(() => runRbacMiddleware('viewer', 'owner')).toThrow(ForbiddenError);
    expect(() => runRbacMiddleware('editor', 'owner')).toThrow(ForbiddenError);
    expect(runRbacMiddleware('owner', 'owner')).toBe(true);
  });
});

describe('Audit Log Security Sanitization (audit.service.ts)', () => {
  it('Strips password, token, and secret fields through allow-list sanitizer', () => {
    const dirtyData = {
      name: 'Test Project',
      email: 'user@test.com',
      password: 'plainPassword123',
      passwordHash: '$2a$12$xyz',
      tokenHash: 'abc123hash',
      apiKey: 'sy_srv_secret123',
      nested: {
        secret: 'supersecret',
        visibleValue: 42,
      },
    };

    const sanitized = sanitizeAuditData(dirtyData) as any;
    expect(sanitized.name).toBe('Test Project');
    expect(sanitized.email).toBe('user@test.com');
    expect(sanitized.password).toBe('[REDACTED]');
    expect(sanitized.passwordHash).toBe('[REDACTED]');
    expect(sanitized.tokenHash).toBe('[REDACTED]');
    expect(sanitized.apiKey).toBe('[REDACTED]');
    expect(sanitized.nested.secret).toBe('[REDACTED]');
    expect(sanitized.nested.visibleValue).toBe(42);
  });
});

describe('Rate Limiting (rateLimiter.ts)', () => {
  it('Blocks after configured maximum requests and sets Retry-After header', () => {
    const limiter = createRateLimiter({ windowMs: 60000, max: 3 });

    const req: any = { ip: '192.168.1.100', headers: { 'x-test-rate-limit': 'true' } };
    let headers: Record<string, string> = {};
    const res: any = {
      setHeader: (k: string, v: string) => {
        headers[k] = v;
      },
    };

    let nextCount = 0;
    const next = () => {
      nextCount++;
    };

    // Requests 1, 2, 3 should pass
    limiter(req, res, next);
    limiter(req, res, next);
    limiter(req, res, next);
    expect(nextCount).toBe(3);

    // Request 4 must throw RateLimitedError
    expect(() => limiter(req, res, next)).toThrow(RateLimitedError);
    expect(headers['Retry-After']).toBeDefined();
  });
});
