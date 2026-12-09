import { describe, it, expect } from 'vitest';
import { zonedWallTimeToUtcIso, utcIsoToWallInput, formatInTimezone } from '../src/lib/timezone.js';
import { resolveDemoUrl, resolveSdkApiBaseUrl } from '../src/lib/env.js';

describe('Dashboard Timezone & Environment URL Utilities', () => {
  it('Converts wall-clock time accurately across distinct IANA timezones regardless of host timezone', () => {
    // 2026-06-15 14:30 in Asia/Kolkata (UTC+05:30 fixed) -> 09:00 UTC
    expect(zonedWallTimeToUtcIso('2026-06-15T14:30', 'Asia/Kolkata')).toBe('2026-06-15T09:00:00.000Z');

    // 2026-06-15 10:00 in America/New_York (EDT = UTC-04:00) -> 14:00 UTC
    expect(zonedWallTimeToUtcIso('2026-06-15T10:00', 'America/New_York')).toBe('2026-06-15T14:00:00.000Z');

    // 2026-01-15 10:00 in America/New_York (EST = UTC-05:00) -> 15:00 UTC
    expect(zonedWallTimeToUtcIso('2026-01-15T10:00', 'America/New_York')).toBe('2026-01-15T15:00:00.000Z');

    // 2026-07-01 12:00 in Europe/London (BST = UTC+01:00) -> 11:00 UTC
    expect(zonedWallTimeToUtcIso('2026-07-01T12:00', 'Europe/London')).toBe('2026-07-01T11:00:00.000Z');
  });

  it('Handles DST spring-forward nonexistent times and fall-back ambiguous times cleanly', () => {
    // US Eastern 2026 spring-forward occurs at 2026-03-08 02:00 -> jumps to 03:00 (02:30 does not exist!)
    expect(() => zonedWallTimeToUtcIso('2026-03-08T02:30', 'America/New_York')).toThrow(/does not exist/i);

    // US Eastern 2026 fall-back occurs at 2026-11-01 02:00 -> 01:30 occurs twice; chooses earlier EDT (-04:00 = 05:30 UTC)
    const fallbackUtc = zonedWallTimeToUtcIso('2026-11-01T01:30', 'America/New_York');
    expect(fallbackUtc).toBe('2026-11-01T05:30:00.000Z');
    expect(utcIsoToWallInput(fallbackUtc, 'America/New_York')).toBe('2026-11-01T01:30');
    expect(formatInTimezone(fallbackUtc, 'America/New_York')).toContain('Nov');
  });

  it('Prevents localhost demo or API URLs from leaking into production builds', () => {
    // Dev defaults cleanly to local demo
    expect(resolveDemoUrl({ DEV: true, PROD: false })).toBe('http://localhost:3001');
    // Prod with unset or localhost demo URL returns null (no localhost leak!)
    expect(resolveDemoUrl({ DEV: false, PROD: true })).toBeNull();
    expect(resolveDemoUrl({ DEV: false, PROD: true, VITE_DEMO_URL: 'http://localhost:3001' })).toBeNull();
    expect(resolveDemoUrl({ DEV: false, PROD: true, VITE_DEMO_URL: 'https://demo.switchyard.dev/' })).toBe(
      'https://demo.switchyard.dev'
    );

    // SDK API URL uses explicit production URL or window origin, never localhost in PROD
    expect(
      resolveSdkApiBaseUrl({ DEV: false, PROD: true, VITE_API_URL: 'http://localhost:4000' }, 'https://app.switchyard.dev')
    ).toBe('https://app.switchyard.dev');
  });
});
