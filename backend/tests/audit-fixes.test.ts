/**
 * Regression tests for the 2026-12-12 audit fixes.
 *
 * Run: npm test   (dummy Supabase env comes from tests/setup-env.ts)
 *
 * Pure unit tests plus HTTP tests against the real Express app
 * on an ephemeral port. Every HTTP case below is answered before
 * any Supabase call is made (validation, missing token, unknown
 * route, malformed JSON), so no network access is needed.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { z } from 'zod';
import {
  isOwnStoragePath,
  queryBooleanSchema,
  storagePathSchema,
} from '../src/validators/common';
import { notificationListQuerySchema, createRechargeSchema } from '../src/validators/wallet.validators';
import { serviceListQuerySchema } from '../src/validators/services.validators';
import { addImageSchema, updateRequestSchema } from '../src/validators/requests.validators';
import { updateProfileSchema } from '../src/validators/auth.validators';
import { numberOr } from '../src/services/settings.service';
import { isUniqueViolation, safeDbMessage } from '../src/utils/errors';
import { zodIssuesToDetails } from '../src/middleware/validate';
import { createApp } from '../src/app';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('query booleans (was: ?flag=false parsed as true)', () => {
  it('parses true/false/1/0 strictly', () => {
    assert.equal(queryBooleanSchema.parse('true'), true);
    assert.equal(queryBooleanSchema.parse('false'), false);
    assert.equal(queryBooleanSchema.parse('1'), true);
    assert.equal(queryBooleanSchema.parse('0'), false);
    assert.equal(queryBooleanSchema.parse(' FALSE '), false);
  });

  it('rejects anything else instead of guessing', () => {
    assert.equal(queryBooleanSchema.safeParse('yes').success, false);
    assert.equal(queryBooleanSchema.safeParse('').success, false);
  });

  it('notifications ?unreadOnly=false really means false', () => {
    assert.equal(notificationListQuerySchema.parse({ unreadOnly: 'false' }).unreadOnly, false);
    assert.equal(notificationListQuerySchema.parse({ unreadOnly: 'true' }).unreadOnly, true);
    assert.equal(notificationListQuerySchema.parse({}).unreadOnly, undefined);
  });

  it('services ?active=true / ?active=false give real booleans', () => {
    assert.equal(serviceListQuerySchema.parse({ active: 'true' }).active, true);
    assert.equal(serviceListQuerySchema.parse({ active: 'false' }).active, false);
  });
});

describe('storage path ownership (was: any path accepted and signed)', () => {
  it('accepts only paths inside the user folder', () => {
    assert.equal(isOwnStoragePath(`${USER}/req/photo.jpg`, USER), true);
    assert.equal(isOwnStoragePath(`${OTHER}/req/photo.jpg`, USER), false);
    assert.equal(isOwnStoragePath('photo.jpg', USER), false);
    assert.equal(isOwnStoragePath(`${USER}photo.jpg`, USER), false);
  });

  it('rejects traversal and empty segments', () => {
    assert.equal(isOwnStoragePath(`${USER}/../${OTHER}/x.jpg`, USER), false);
    assert.equal(isOwnStoragePath(`${USER}//x.jpg`, USER), false);
    assert.equal(isOwnStoragePath(`${USER}/./x.jpg`, USER), false);
  });

  it('schema rejects absolute / traversal paths', () => {
    assert.equal(storagePathSchema.safeParse('/etc/passwd').success, false);
    assert.equal(storagePathSchema.safeParse(`${USER}/../x`).success, false);
    assert.equal(storagePathSchema.safeParse(`${USER}/a.jpg`).success, true);
    assert.equal(addImageSchema.safeParse({ storagePath: '../x' }).success, false);
    assert.equal(
      createRechargeSchema.safeParse({ amount: 50, paymentMethod: 'cash', proofStoragePath: '/x' }).success,
      false,
    );
  });
});

describe('profile avatar URL (was: javascript: URLs accepted)', () => {
  it('rejects non-http schemes', () => {
    assert.equal(updateProfileSchema.safeParse({ avatarUrl: 'javascript:alert(1)' }).success, false);
    assert.equal(updateProfileSchema.safeParse({ avatarUrl: 'data:text/html,hi' }).success, false);
  });
  it('accepts https and null', () => {
    assert.equal(updateProfileSchema.safeParse({ avatarUrl: 'https://cdn.example.com/a.png' }).success, true);
    assert.equal(updateProfileSchema.safeParse({ avatarUrl: null }).success, true);
  });
});

describe('request update (was: empty patch sent to the database)', () => {
  it('rejects an empty body', () => {
    assert.equal(updateRequestSchema.safeParse({}).success, false);
  });
  it('accepts a single field', () => {
    assert.equal(updateRequestSchema.safeParse({ deviceModel: 'iPhone 13' }).success, true);
  });
});

describe('platform settings (was: 0 silently replaced by the default)', () => {
  it('keeps a legitimate 0', () => {
    assert.equal(numberOr(0, 30), 0);
    assert.equal(numberOr('0', 0.05), 0);
  });
  it('parses stored numbers and numeric strings', () => {
    assert.equal(numberOr(0.05, 0.1), 0.05);
    assert.equal(numberOr('24', 1), 24);
  });
  it('falls back only for missing / non-numeric values', () => {
    assert.equal(numberOr(null, 30), 30);
    assert.equal(numberOr(undefined, 30), 30);
    assert.equal(numberOr('', 30), 30);
    assert.equal(numberOr('abc', 30), 30);
  });
});

describe('database error helpers', () => {
  it('detects unique violations by constraint', () => {
    const err = { code: '23505', message: 'duplicate key value violates unique constraint "profiles_phone_unique"' };
    assert.equal(isUniqueViolation(err, 'profiles_phone_unique'), true);
    assert.equal(isUniqueViolation(err, 'other_constraint'), false);
    assert.equal(isUniqueViolation({ code: '23503' }), false);
    assert.equal(isUniqueViolation(null), false);
  });
  it('safeDbMessage returns only the public message', () => {
    const original = console.error;
    console.error = () => undefined;
    try {
      assert.equal(safeDbMessage('ctx', { message: 'relation "x" does not exist' }, 'Could not save'), 'Could not save');
    } finally {
      console.error = original;
    }
  });
});

describe('validation error details', () => {
  it('maps zod issues to dotted field paths', () => {
    const schema = z.object({ a: z.object({ b: z.string({ error: 'b is required' }) }) });
    const result = schema.safeParse({ a: {} });
    assert.equal(result.success, false);
    if (!result.success) {
      assert.deepEqual(zodIssuesToDetails(result.error, ''), [{ field: 'a.b', message: 'b is required' }]);
    }
  });
});

describe('HTTP behaviour (real Express app, no Supabase calls)', () => {
  let server: Server;
  let base = '';

  before(async () => {
    server = createApp().listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('health check is up', async () => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as { status: string }).status, 'ok');
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  it('malformed JSON is a 400, not a 500', async () => {
    const res = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"email": ',
    });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { error: { code: string } }).error.code, 'INVALID_JSON');
  });

  it('validation errors carry the per-field messages', async () => {
    const res = await fetch(`${base}/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'a@b.co', password: 'longenough', fullName: 'Test User', role: 'technician',
        technicianProfile: { deviceCategories: ['smartphones'] },
      }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: { code: string; message: string; details: { field: string; message: string }[] } };
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.ok(body.error.details.some((d) => d.field === 'phone' && d.message === 'Phone number is required for technicians'));
    assert.equal(body.error.message, 'Phone number is required for technicians');
  });

  it('public signup can never create an admin', async () => {
    const res = await fetch(`${base}/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.co', password: 'longenough', fullName: 'Test User', role: 'admin', phone: '0612345678' }),
    });
    assert.equal(res.status, 400);
  });

  it('protected routes require a token', async () => {
    for (const path of ['/auth/me', '/notifications?unreadOnly=false', '/technicians', '/admin/dashboard', '/wallet/me']) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 401, path);
    }
  });

  it('logout without a token succeeds without touching anyone else', async () => {
    const res = await fetch(`${base}/auth/logout`, { method: 'POST' });
    assert.equal(res.status, 200);
  });

  it('unknown routes are 404 JSON', async () => {
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    assert.equal(((await res.json()) as { error: { code: string } }).error.code, 'NOT_FOUND');
  });
});
