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
  },
};

describe('signupSchema — client phone required', () => {
  it('rejects a client signup without a phone number', () => {
    const { phone: _phone, ...noPhone } = CLIENT_BASE;
    const result = signupSchema.safeParse(noPhone);
    assert.equal(result.success, false);
    assert.ok(JSON.stringify(result.error?.issues).includes('phone'));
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

describe('signupSchema — technician', () => {
  it('rejects a technician signup without a city', () => {
    const { city: _city, ...profileNoCity } = TECHNICIAN_BASE.technicianProfile;
    const result = signupSchema.safeParse({
      ...TECHNICIAN_BASE,
      technicianProfile: profileNoCity,
    });
    assert.equal(result.success, false);
  });

  it('rejects a technician signup without GPS coordinates', () => {
    const { latitude: _lat, longitude: _lng, ...profileNoGps } = TECHNICIAN_BASE.technicianProfile;
    const result = signupSchema.safeParse({
      ...TECHNICIAN_BASE,
      technicianProfile: profileNoGps,
    });
    assert.equal(result.success, false);
  });

  it('rejects a technician signup with an unknown device category', () => {
    const result = signupSchema.safeParse({
      ...TECHNICIAN_BASE,
      technicianProfile: { ...TECHNICIAN_BASE.technicianProfile, deviceCategories: ['televisions'] },
    });
    assert.equal(result.success, false);
  });

  it('accepts all six seeded device categories', () => {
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
});
