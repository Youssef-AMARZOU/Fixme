/**
 * Geography helpers. Distance itself is computed by PostGIS
 * (ST_DWithin / ST_Distance) in the database — never in JS.
 * These helpers only validate coordinates and describe the
 * progressive radius expansion.
 */

export function isValidLatitude(lat: number): boolean {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90;
}

export function isValidLongitude(lng: number): boolean {
  return Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

/**
 * Progressive nearby-search radii (km), from
 * platform_settings.nearby_radii_km. Approved default:
 * [5, 10, 25, 50]. The search tries each radius in order and
 * stops at the first one returning at least
 * nearby_min_technicians (default 3) eligible technicians.
 */
export function expandRadii(radiiKm: number[]): number[] {
  const sorted = [...radiiKm].filter((r) => r > 0).sort((a, b) => a - b);
  return sorted.length > 0 ? sorted : [5, 10, 25, 50];
}
