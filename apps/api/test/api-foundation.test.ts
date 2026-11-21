import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { ValidationError, ConflictError } from '../src/lib/errors.js';
import { prisma } from '../src/lib/db.js';

describe('API Foundation & Endpoints (app.ts)', () => {
  const app = createApp();

  it('GET /healthz always returns 200 { status: "ok" } and X-Request-Id', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.headers['x-request-id']).toMatch(/^req_/);
  });

  it('GET /healthz preserves client supplied X-Request-Id', async () => {
    const clientReqId = 'custom-trace-id-12345';
    const res = await request(app).get('/healthz').set('X-Request-Id', clientReqId);
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe(clientReqId);
  });

  it('Unknown route returns 404 in standard error envelope', async () => {
    const res = await request(app).get('/api/unknown/nonexistent-route');
    expect(res.status).toBe(404);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.requestId).toBeDefined();
  });

  it('Malformed JSON returns 400 BAD_REQUEST in standard error envelope', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{ malformed json');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('GET /readyz returns 503 when database is unreachable', async () => {
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('Connection refused'));
    const res = await request(app).get('/readyz');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('error');
  });

  it('GET /readyz returns 200 when database responds', async () => {
    vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ '?column?': 1 }]);
    const res = await request(app).get('/readyz');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
  });
});
