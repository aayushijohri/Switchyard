import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createDemoApp, DemoFlagClient, escapeHtml } from '../src/app.js';

describe('Demo Store Security & Truthfulness', () => {
  it('Escapes XSS payloads in query parameters and remote flag values', async () => {
    const xssPayload = '"><script>alert("xss")</script><img src=x onerror=alert(1)>';
    const mockClient: DemoFlagClient = {
      isEnabled: () => true,
      evaluate: () => ({
        variant: 'promo<script>bad()</script>',
        value: true,
        reason: { kind: 'RULE_MATCH', ruleId: 'rule_<bad>' },
      }),
      getValue: (_key, _ctx, fallback) => {
        if (_key === 'checkout-banner') return xssPayload as any;
        if (_key === 'shipping-options') {
          return [{ name: '<b>Air</b>', eta: '<script>1</script>', price: '$9' }] as any;
        }
        return fallback;
      },
      getStatus: () => ({
        isReady: true,
        isStale: false,
        version: 7,
        lastSyncAt: Date.now(),
        lastError: null,
      }),
    };

    const app = createDemoApp(mockClient, true);
    const res = await request(app).get('/').query({
      user: xssPayload,
      country: '"><svg onload=alert(1)>',
      email: 'evil<script>@test.com',
    });

    expect(res.status).toBe(200);
    expect(res.text).not.toContain('<script>alert("xss")</script>');
    expect(res.text).not.toContain('<script>bad()</script>');
    expect(res.text).not.toContain('<svg onload=alert(1)>');
    expect(res.text).not.toContain('<script>1</script>');
    expect(res.text).toContain(escapeHtml(xssPayload));
    expect(res.text).toContain('Local SDK Connected (v7)');
    expect(res.text).toContain('SIMULATED CHECKOUT');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('Shows truthful disconnected/stale/unconfigured SDK status instead of hardcoded active badge', async () => {
    const unreadyClient: DemoFlagClient = {
      isEnabled: () => false,
      evaluate: (_k, _c, d) => ({ variant: '', value: d, reason: { kind: 'ERROR', error: 'NOT_READY' } }),
      getValue: (_k, _c, d) => d,
      getStatus: () => ({
        isReady: false,
        isStale: false,
        version: 0,
        lastSyncAt: null,
        lastError: new Error('Offline'),
      }),
    };

    const appUnready = createDemoApp(unreadyClient, true);
    const res1 = await request(appUnready).get('/');
    expect(res1.text).toContain('SDK Unavailable — Using Code Defaults');
    expect(res1.text).not.toContain('Local SDK Connected');

    const staleClient: DemoFlagClient = {
      ...unreadyClient,
      getStatus: () => ({
        isReady: true,
        isStale: true,
        version: 3,
        lastSyncAt: Date.now(),
        lastError: new Error('ETIMEDOUT'),
      }),
    };
    const appStale = createDemoApp(staleClient, true);
    const res2 = await request(appStale).get('/');
    expect(res2.text).toContain('Local SDK Stale Fallback (v3)');

    const appNoKey = createDemoApp(null, false);
    const res3 = await request(appNoKey).get('/');
    expect(res3.text).toContain('SDK Key Not Configured — Using Code Defaults');
  });
});
