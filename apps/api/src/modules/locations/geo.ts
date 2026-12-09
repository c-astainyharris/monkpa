import { COUNTY_BOUNDARIES, type Polygon, type Ring } from './county-boundaries.js';

/**
 * Pin-in-county check for REQ-LOC-001 ("Given a map pin outside the chosen county, when a
 * listing is submitted, then the API returns 422 location.pin_outside_county").
 *
 * Boundaries are Natural Earth 1:10m, accurate to roughly 1 km. Real coastal homes (Mamba
 * Point, ELWA) can fall just outside the simplified coastline, and border homes can fall just
 * across a simplified border. So a pin is accepted when it is:
 *   1. inside the chosen county, or
 *   2. inside no county (sea or the simplified edge) and within COAST_TOLERANCE_M of it, or
 *   3. inside a neighbouring county but within BORDER_TOLERANCE_M of the chosen county.
 */
export const COAST_TOLERANCE_M = 2_000;
export const BORDER_TOLERANCE_M = 1_000;

// Liberia's bounding box with a small margin; anything outside is rejected immediately.
const LIBERIA_BOX = { minLat: 4.2, maxLat: 8.7, minLng: -11.7, maxLng: -7.3 };

function inRing(lng: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPolygon(lng: number, lat: number, polygon: Polygon): boolean {
  const [outer, ...holes] = polygon;
  return inRing(lng, lat, outer) && !holes.some((hole) => inRing(lng, lat, hole));
}

/** Distance in metres from a point to a segment, on a local flat projection (fine at ~1 km). */
function segmentDistanceM(lat: number, lng: number, a: [number, number], b: [number, number]): number {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_540;
  const px = lng * kx, py = lat * ky;
  const ax = a[0] * kx, ay = a[1] * ky;
  const dx = b[0] * kx - ax, dy = b[1] * ky - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function distanceToCountyM(name: string, lat: number, lng: number): number {
  let best = Infinity;
  for (const polygon of COUNTY_BOUNDARIES[name] ?? []) {
    for (const ring of polygon) {
      for (let i = 0; i < ring.length - 1; i++) {
        best = Math.min(best, segmentDistanceM(lat, lng, ring[i], ring[i + 1]));
      }
    }
  }
  return best;
}

export function hasBoundary(countyName: string): boolean {
  return countyName in COUNTY_BOUNDARIES;
}

/** The county a point falls in, by boundary only (no tolerance), or null. */
export function countyAt(lat: number, lng: number): string | null {
  for (const [name, polygons] of Object.entries(COUNTY_BOUNDARIES)) {
    if (polygons.some((polygon) => inPolygon(lng, lat, polygon))) return name;
  }
  return null;
}

export type PinCheck =
  | { ok: true; exact: boolean }
  | { ok: false; reason: 'outside_liberia' | 'other_county' | 'too_far'; foundIn: string | null };

export function checkPinInCounty(countyName: string, lat: number, lng: number): PinCheck {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, reason: 'outside_liberia', foundIn: null };
  if (lat < LIBERIA_BOX.minLat || lat > LIBERIA_BOX.maxLat || lng < LIBERIA_BOX.minLng || lng > LIBERIA_BOX.maxLng) {
    return { ok: false, reason: 'outside_liberia', foundIn: null };
  }
  const foundIn = countyAt(lat, lng);
  if (foundIn === countyName) return { ok: true, exact: true };

  const distance = distanceToCountyM(countyName, lat, lng);
  if (foundIn === null && distance <= COAST_TOLERANCE_M) return { ok: true, exact: false };
  if (foundIn !== null && distance <= BORDER_TOLERANCE_M) return { ok: true, exact: false };
  return { ok: false, reason: foundIn ? 'other_county' : 'too_far', foundIn };
}
