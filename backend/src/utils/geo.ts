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

export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * Reads a PostGIS point as returned by PostgREST: GeoJSON
 * ({ type: 'Point', coordinates: [lng, lat] }), WKT/EWKT
 * ("SRID=4326;POINT(lng lat)") or (E)WKB hex.
 */
export function parsePoint(location: unknown): LatLng | null {
  if (!location) return null;
  if (typeof location === 'object') {
    const coords = (location as { coordinates?: unknown }).coordinates;
    if (Array.isArray(coords) && coords.length >= 2) {
      const [lng, lat] = coords.map(Number);
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    }
    return null;
  }
  const text = String(location);
  const wkt = /POINT\s*\(\s*(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)\s*\)/i.exec(text);
  if (wkt) return { lng: Number(wkt[1]), lat: Number(wkt[2]) };
  if (/^[0-9a-f]+$/i.test(text) && text.length >= 42) {
    const buf = Buffer.from(text, 'hex');
    const le = buf[0] === 1;
    const type = le ? buf.readUInt32LE(1) : buf.readUInt32BE(1);
    if ((type & 0xff) !== 1) return null; // not a Point
    const offset = type & 0x20000000 ? 9 : 5; // skip SRID when present
    const x = le ? buf.readDoubleLE(offset) : buf.readDoubleBE(offset);
    const y = le ? buf.readDoubleLE(offset + 8) : buf.readDoubleBE(offset + 8);
    return Number.isFinite(x) && Number.isFinite(y) ? { lng: x, lat: y } : null;
  }
  return null;
}

/**
 * Privacy: coordinates rounded to 2 decimals (~1.1 km). Used
 * wherever a party may know roughly where the other one is
 * (technician <-> prospective client) but not the exact point.
 */
export function approximate(point: LatLng | null): LatLng | null {
  if (!point) return null;
  return { lat: Math.round(point.lat * 100) / 100, lng: Math.round(point.lng * 100) / 100 };
}

/** Great-circle distance in km (display only; matching is done by PostGIS). */
export function distanceKm(a: LatLng | null, b: LatLng | null): number | null {
  if (!a || !b) return null;
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * r * Math.asin(Math.sqrt(h)) * 100) / 100;
}
