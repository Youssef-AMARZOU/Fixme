/**
 * FixMe backend validator + signup-guard unit tests.
 *
 * Run: npm test
 * (tests/setup-env.ts sets dummy Supabase env vars first —
 * importing auth.service pulls in the env-validated Supabase
 * clients, which refuse to load without them. No network
 * call is made: these tests only exercise Zod schemas and
 * the pure isPreExistingAccount helper.)
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  signupSchema,
  technicianProfileSchema,
  updateProfileSchema,
  DEVICE_CATEGORY_SLUGS,
} from '../src/validators/auth.validators';
import { isPreExistingAccount } from '../src/services/auth.service';

const CLIENT_BASE = {
  email: 'test-customer@example.com',
  password: 'Test1234!',
  fullName: 'Test Customer',
  role: 'client' as const,
  phone: '0640867534',
};

const TECHNICIAN_BASE = {
  email: 'test-tech@example.com',
  password: 'Test1234!',
  fullName: 'Test Technician',
  role: 'technician' as const,
  phone: '0612345678',
  technicianProfile: {
    phone: '0612345678',
    city: 'Casablanca',
    latitude: 33.5731,
    longitude: -7.5898,
    deviceCategories: ['smartphones'],
  },
};

describe('signupSchema — client phone optional', () => {
  it('accepts a client signup with email only (no phone)', () => {
    const { phone: _phone, ...noPhone } = CLIENT_BASE;
    const result = signupSchema.safeParse(noPhone);
    assert.equal(result.success, true);
  });

  it('still rejects a technician signup without a phone number', () => {
    const { phone: _phone, ...noPhone } = TECHNICIAN_BASE;
    const result = signupSchema.safeParse({ ...noPhone, technicianProfile: { deviceCategories: ['smartphones'] } });
    assert.equal(result.success, false);
    assert.ok(JSON.stringify(result.error?.issues).includes('Phone number is required for technicians'));
  });

  it('rejects a client signup with an invalid phone number', () => {
    const result = signupSchema.safeParse({ ...CLIENT_BASE, phone: '123' });
    assert.equal(result.success, false);
  });

  it('accepts a client signup with a Moroccan phone (normalized to +212)', () => {
    const result = signupSchema.safeParse(CLIENT_BASE);
    assert.equal(result.success, true);
    if (result.success) assert.equal(result.data.phone, '+212640867534');
  });

  it('rejects a client sending technicianProfile / services', () => {
    const result = signupSchema.safeParse({
      ...CLIENT_BASE,
      technicianProfile: { city: 'Casablanca' },
    });
    assert.equal(result.success, false);
    const withServices = signupSchema.safeParse({ ...CLIENT_BASE, services: [{ name: 'Screen fix' }] });
    assert.equal(withServices.success, false);
  });
});

describe('signupSchema — client location pair validation', () => {
  it('rejects a client location with latitude but no longitude', () => {
    const result = signupSchema.safeParse({
      ...CLIENT_BASE,
      clientLocation: { latitude: 33.5731 },
    });
    assert.equal(result.success, false);
  });

  it('rejects out-of-range coordinates', () => {
    const result = signupSchema.safeParse({
      ...CLIENT_BASE,
      clientLocation: { latitude: 120, longitude: -7.5 },
    });
    assert.equal(result.success, false);
  });

  it('accepts a full client location (coordinates + address + city)', () => {
    const result = signupSchema.safeParse({
      ...CLIENT_BASE,
      clientLocation: { latitude: 33.5731, longitude: -7.5898, locationText: 'Maarif, Casablanca', city: 'Casablanca' },
    });
    assert.equal(result.success, true);
    if (result.success) {
      assert.equal(result.data.clientLocation?.latitude, 33.5731);
      assert.equal(result.data.clientLocation?.city, 'Casablanca');
    }
  });
});

describe('signupSchema — technician (minimal registration)', () => {
  it('accepts a technician signup with only phone + specialization (no city, no GPS)', () => {
    const result = signupSchema.safeParse({
      ...TECHNICIAN_BASE,
      technicianProfile: { phone: '0612345678', deviceCategories: ['computers-laptops'] },
    });
    assert.equal(result.success, true);
  });

  it('rejects a technician signup without a device specialization', () => {
    const { deviceCategories: _c, ...noCategory } = TECHNICIAN_BASE.technicianProfile;
    const result = signupSchema.safeParse({ ...TECHNICIAN_BASE, technicianProfile: noCategory });
    assert.equal(result.success, false);
  });

  it('rejects latitude without longitude', () => {
    const { longitude: _lng, ...halfGps } = TECHNICIAN_BASE.technicianProfile;
    const result = signupSchema.safeParse({ ...TECHNICIAN_BASE, technicianProfile: halfGps });
    assert.equal(result.success, false);
  });

  it('rejects a malformed device category slug (existence is checked by the service)', () => {
    const result = signupSchema.safeParse({
      ...TECHNICIAN_BASE,
      technicianProfile: { ...TECHNICIAN_BASE.technicianProfile, deviceCategories: ['Not A Slug!'] },
    });
    assert.equal(result.success, false);
  });

  it('accepts all six seeded device category slugs', () => {
    const result = signupSchema.safeParse({
      ...TECHNICIAN_BASE,
      technicianProfile: { ...TECHNICIAN_BASE.technicianProfile, deviceCategories: [...DEVICE_CATEGORY_SLUGS] },
    });
    assert.equal(result.success, true);
  });

  it('rejects role admin', () => {
    const result = signupSchema.safeParse({ ...CLIENT_BASE, role: 'admin' });
    assert.equal(result.success, false);
  });
});

describe('specialties — string → array backward compatibility', () => {
  it('accepts a legacy free-text string as a single-item array (signup)', () => {
    const result = signupSchema.safeParse({
      ...TECHNICIAN_BASE,
      technicianProfile: { ...TECHNICIAN_BASE.technicianProfile, specialties: 'Screen Replacement' },
    });
    assert.equal(result.success, true);
    if (result.success) {
      assert.deepEqual(result.data.technicianProfile?.specialties, ['Screen Replacement']);
    }
  });

  it('accepts a specialties array and rejects duplicates (PUT /technicians/me)', () => {
    const ok = technicianProfileSchema.safeParse({
      phone: '0612345678',
      specialties: ['Screen Replacement', 'Battery Replacement'],
      customSpecialties: ['Water damage repair'],
      deviceCategories: ['smartphones'],
      serviceAreaKm: 10,
      serviceAreaText: 'Casablanca and suburbs',
    });
    assert.equal(ok.success, true);

    const dup = technicianProfileSchema.safeParse({
      phone: '0612345678',
      specialties: ['Screen Replacement', 'screen replacement'],
    });
    assert.equal(dup.success, false);
  });

  it('rejects a negative service area', () => {
    const result = technicianProfileSchema.safeParse({
      phone: '0612345678',
      serviceAreaKm: -5,
    });
    assert.equal(result.success, false);
  });

  it('rejects latitude without longitude on PUT /technicians/me', () => {
    const result = technicianProfileSchema.safeParse({ phone: '0612345678', latitude: 33.5 });
    assert.equal(result.success, false);
  });
});

describe('updateProfileSchema — client location pair', () => {
  it('rejects longitude without latitude', () => {
    const result = updateProfileSchema.safeParse({ longitude: -7.5898 });
    assert.equal(result.success, false);
  });

  it('accepts a full location pair with address and city', () => {
    const result = updateProfileSchema.safeParse({
      latitude: 33.5731,
      longitude: -7.5898,
      locationText: 'Maarif',
      city: 'Casablanca',
    });
    assert.equal(result.success, true);
  });
});

describe('isPreExistingAccount — signup orphan-cleanup guard', () => {
  const now = Date.now();

  it('returns true when a profiles row already exists', () => {
    assert.equal(isPreExistingAccount({ id: 'u1' }, new Date(now).toISOString(), now), true);
  });

  it('returns true when the Auth user predates this signup call', () => {
    // User created an hour ago — this call did not create it.
    assert.equal(isPreExistingAccount(null, new Date(now - 3600_000).toISOString(), now), true);
  });

  it('returns false for an Auth user created by this call (fresh signup)', () => {
    assert.equal(isPreExistingAccount(null, new Date(now).toISOString(), now), false);
  });

  it('returns false when the Auth user has no created_at timestamp', () => {
    assert.equal(isPreExistingAccount(null, undefined, now), false);
  });

  it('tolerates a few seconds of clock skew between app server and Supabase', () => {
    // Created 2s before the call started: within the 5s skew
    // allowance, so treated as created by this call.
    assert.equal(isPreExistingAccount(null, new Date(now - 2000).toISOString(), now), false);
  });

  it('returns true for Supabase\'s obfuscated "already registered" user (empty identities)', () => {
    // Fresh-looking created_at, but identities: [] means the email exists.
    assert.equal(isPreExistingAccount(null, new Date(now).toISOString(), now, []), true);
  });

  it('returns false for a genuine new user with an identity', () => {
    assert.equal(isPreExistingAccount(null, new Date(now).toISOString(), now, [{ provider: 'email' }]), false);
  });
});

describe('marketplace rules — offers and requests', () => {
  it('requires an estimated duration on every offer', async () => {
    const { createOfferSchema } = await import('../src/validators/requests.validators');
    assert.equal(createOfferSchema.safeParse({ price: 250 }).success, false);
    assert.equal(createOfferSchema.safeParse({ price: 250, estimatedDurationMinutes: 30 }).success, true);
    assert.equal(createOfferSchema.safeParse({ price: 250, estimatedDurationMinutes: 2 }).success, false);
  });

  it('requires a device category on a new request and pairs lat/lng', async () => {
    const { createRequestSchema } = await import('../src/validators/requests.validators');
    const base = { problemDescription: 'Screen cracked after a fall', deviceBrand: 'Apple', deviceModel: 'iPhone 13' };
    assert.equal(createRequestSchema.safeParse(base).success, false);
    assert.equal(createRequestSchema.safeParse({ ...base, deviceCategory: 'smartphones' }).success, true);
    assert.equal(createRequestSchema.safeParse({ ...base, deviceCategory: 'smartphones', latitude: 33.5 }).success, false);
  });

  it('logs in with an email OR a phone, not both and not neither', async () => {
    const { loginSchema } = await import('../src/validators/auth.validators');
    assert.equal(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success, true);
    assert.equal(loginSchema.safeParse({ phone: '0612345678', password: 'x' }).success, true);
    assert.equal(loginSchema.safeParse({ password: 'x' }).success, false);
    assert.equal(loginSchema.safeParse({ email: 'a@b.co', phone: '0612345678', password: 'x' }).success, false);
  });
});

describe('geo helpers', () => {
  it('parses GeoJSON, EWKT and EWKB hex points and approximates them', async () => {
    const { parsePoint, approximate, distanceKm } = await import('../src/utils/geo');
    assert.deepEqual(parsePoint({ type: 'Point', coordinates: [-7.5898, 33.5731] }), { lat: 33.5731, lng: -7.5898 });
    assert.deepEqual(parsePoint('SRID=4326;POINT(-7.5898 33.5731)'), { lat: 33.5731, lng: -7.5898 });
    // EWKB (little endian, SRID 4326) for POINT(-7.5 33.5)
    const buf = Buffer.alloc(25);
    buf.writeUInt8(1, 0); buf.writeUInt32LE(0x20000001, 1); buf.writeUInt32LE(4326, 5);
    buf.writeDoubleLE(-7.5, 9); buf.writeDoubleLE(33.5, 17);
    assert.deepEqual(parsePoint(buf.toString('hex')), { lat: 33.5, lng: -7.5 });
    assert.deepEqual(approximate({ lat: 33.57312, lng: -7.58987 }), { lat: 33.57, lng: -7.59 });
    const d = distanceKm({ lat: 33.5731, lng: -7.5898 }, { lat: 34.0209, lng: -6.8416 });
    assert.ok(d !== null && d > 80 && d < 95, `Casablanca–Rabat ≈ 87 km, got ${d}`);
  });
});

// ---- Client price on a new request (optional) ----
import { createRequestSchema as clientPriceRequestSchema } from '../src/validators/requests.validators';

describe('createRequestSchema clientPrice', () => {
  const base = { deviceCategory: 'phone', problemDescription: 'Screen is cracked and touch fails' };
  it('accepts a request without a price', () => {
    const r = clientPriceRequestSchema.safeParse(base);
    assert.equal(r.success, true);
    assert.equal(r.success && r.data.clientPrice, undefined);
  });
  it('accepts a positive client price', () => {
    const r = clientPriceRequestSchema.safeParse({ ...base, clientPrice: 350 });
    assert.equal(r.success && r.data.clientPrice, 350);
  });
  it('rejects zero, negative and absurd prices', () => {
    for (const clientPrice of [0, -10, 5_000_000]) {
      assert.equal(clientPriceRequestSchema.safeParse({ ...base, clientPrice }).success, false);
    }
  });
});
