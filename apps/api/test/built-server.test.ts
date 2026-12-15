import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlagEnvironmentConfigSchema } from '@switchyard/eval-core';

const __dirname = dirname(fileURLToPath(import.meta.url));
const builtAppPath = resolve(__dirname, '../dist/app.js');
const builtErrorHandlerPath = resolve(__dirname, '../dist/lib/errorHandler.js');

describe('Built Server Verification (compiled dist ESM + @switchyard/eval-core ESM)', () => {
  it('compiled dist artifacts exist for the API server', () => {
    expect(existsSync(builtAppPath)).toBe(true);
    expect(existsSync(builtErrorHandlerPath)).toBe(true);
  });

  it('built Express app sets trust proxy to false by default', async () => {
    const { createApp } = await import(builtAppPath);
    const app = createApp();
    expect(app.get('trust proxy')).toBe(false);
  });

  it('built API errorHandler recognizes ZodError thrown by @switchyard/eval-core and returns 422', async () => {
    const { errorHandler } = await import(builtErrorHandlerPath);
    let caught: unknown;
    try {
      FlagEnvironmentConfigSchema.parse({
        offVariant: '',
        rules: [],
        fallthrough: { type: 'variant', variant: '' },
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeDefined();

    let statusCode = 0;
    let bodyPayload: any = null;
    const req = { id: 'req_test_zod', originalUrl: '/test', method: 'POST' } as any;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        bodyPayload = payload;
        return this;
      },
    } as any;

    errorHandler(caught, req, res, () => {});
    expect(statusCode).toBe(422);
    expect(bodyPayload?.error?.code).toBe('VALIDATION_ERROR');
  });

  it('built API returns 422 VALIDATION_ERROR on invalid /api/auth/signup body (not 500)', async () => {
    const { createApp } = await import(builtAppPath);
    const app = createApp();
    const res = await request(app)
      .post('/api/auth/signup')
      .set('Content-Type', 'application/json')
      .send({ email: 'not-an-email', password: '123' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('built API returns 413 PAYLOAD_TOO_LARGE on oversized request bodies (>64kb)', async () => {
    const { createApp } = await import(builtAppPath);
    const app = createApp();
    const oversized = JSON.stringify({ data: 'x'.repeat(80 * 1024) });
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(oversized);

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('built API maps Prisma P2002 unique violation to 409 CONFLICT and P2003 to 409 RESOURCE_IN_USE', async () => {
    const { errorHandler } = await import(builtErrorHandlerPath);
    const req = { id: 'req_prisma', originalUrl: '/test', method: 'POST' } as any;

    const runCase = (code: string) => {
      let status = 0;
      let jsonBody: any = null;
      const res = {
        status(s: number) {
          status = s;
          return this;
        },
        json(b: unknown) {
          jsonBody = b;
          return this;
        },
      } as any;
      errorHandler({ code, message: 'Prisma error' }, req, res, () => {});
      return { status, jsonBody };
    };

    const p2002 = runCase('P2002');
    expect(p2002.status).toBe(409);
    expect(p2002.jsonBody.error.code).toBe('CONFLICT');

    const p2003 = runCase('P2003');
    expect(p2003.status).toBe(409);
    expect(p2003.jsonBody.error.code).toBe('RESOURCE_IN_USE');
  });
});
