import { getStringSetting } from '../../settings.js';
import type { PrismaClient } from '@prisma/client';
import type { ProblemFieldError } from '../../middleware/problem.js';
import { checkPinInCounty } from './geo.js';
import { aliasList, foldName } from './names.js';

export type LocationInput = {
  countyId: string;
  districtId?: string;
  communityId?: string;
  lat: number;
  lng: number;
};

export type ResolvedLocation = {
  countyId: string;
  districtId: string;
  communityId: string | null;
  lat: number;
  lng: number;
};

export type LocationProblem = { status: 422; code: string; detail: string; errors: ProblemFieldError[] };

const problem = (code: string, field: string, detail: string): LocationProblem => ({
  status: 422,
  code,
  detail,
  errors: [{ field, code, message: detail }],
});

/**
 * Validates a listing's place against the gazetteer (REQ-LOC-001, required-fields table):
 * county, district and community must exist and nest correctly, and the map pin must lie
 * inside the county. A community is required whenever the chosen district has communities
 * in the gazetteer; districts with none yet (most outside Greater Monrovia) accept a listing
 * without one until the super admin adds them.
 */
export async function resolveListingLocation(
  prisma: PrismaClient,
  input: LocationInput,
): Promise<{ ok: true; value: ResolvedLocation } | { ok: false; problem: LocationProblem }> {
  const county = await prisma.county.findUnique({ where: { id: input.countyId }, select: { id: true, name: true } });
  if (!county) return { ok: false, problem: problem('location.unknown_county', 'countyId', 'Choose a county from the list.') };
  const pilot = await pilotCounty(prisma);
  if (pilot && pilot.id !== county.id) {
    return { ok: false, problem: problem('location.outside_pilot', 'countyId', `MonKpa is starting in ${pilot.name} County. Listings in other counties open later.`) };
  }

  let districtId = input.districtId;
  let communityId: string | null = null;

  if (input.communityId) {
    const community = await prisma.community.findUnique({
      where: { id: input.communityId },
      select: { id: true, districtId: true, district: { select: { countyId: true } } },
    });
    if (!community) {
      return { ok: false, problem: problem('location.unknown_community', 'communityId', 'Choose a community from the list.') };
    }
    if (districtId && districtId !== community.districtId) {
      return { ok: false, problem: problem('location.mismatch', 'communityId', 'That community is not in the chosen district.') };
    }
    if (community.district.countyId !== county.id) {
      return { ok: false, problem: problem('location.mismatch', 'communityId', 'That community is not in the chosen county.') };
    }
    districtId = community.districtId;
    communityId = community.id;
  }

  if (!districtId) {
    return { ok: false, problem: problem('location.district_required', 'districtId', 'Choose a district.') };
  }
  const district = await prisma.district.findUnique({
    where: { id: districtId },
    select: { id: true, countyId: true, _count: { select: { communities: true } } },
  });
  if (!district) return { ok: false, problem: problem('location.unknown_district', 'districtId', 'Choose a district from the list.') };
  if (district.countyId !== county.id) {
    return { ok: false, problem: problem('location.mismatch', 'districtId', 'That district is not in the chosen county.') };
  }
  if (!communityId && district._count.communities > 0) {
    return { ok: false, problem: problem('location.community_required', 'communityId', 'Choose a community in this district.') };
  }

  const pin = checkPinInCounty(county.name, input.lat, input.lng);
  if (!pin.ok) {
    const detail =
      pin.reason === 'outside_liberia'
        ? 'The map pin is outside Liberia. Move it to the place.'
        : pin.foundIn
          ? `The map pin is in ${pin.foundIn} County, not ${county.name}. Move the pin or change the county.`
          : `The map pin is outside ${county.name} County. Move it to the place.`;
    return { ok: false, problem: problem('location.pin_outside_county', 'lat', detail) };
  }

  return { ok: true, value: { countyId: county.id, districtId, communityId, lat: input.lat, lng: input.lng } };
}

/**
 * Communities whose name or alias appears in free search text, so "room in Redlight" finds
 * listings in Red Light even when the listing text spells it differently. Short keys (under
 * 4 letters) are ignored to avoid accidental matches.
 */
export async function communityIdsMentionedIn(prisma: PrismaClient, query: string): Promise<string[]> {
  const q = foldName(query);
  if (q.length < 4) return [];
  const communities = await prisma.community.findMany({ select: { id: true, name: true, aliases: true } });
  return communities
    .filter((c) => [c.name, ...aliasList(c.aliases)].some((label) => {
      const key = foldName(label);
      return key.length >= 4 && q.includes(key);
    }))
    .map((c) => c.id);
}

// Categories whose public pin is blurred: "Room and house pins are shown within about 200 m,
// not at the exact door; hotels, guest houses and restaurants show exact pins."
const APPROXIMATE_PIN_CATEGORIES = new Set(['empty_single_room', 'apartment', 'whole_house']);
const PIN_GRID_DEGREES = 0.002; // about 220 m at Liberia's latitude

/**
 * Pin as shown to the public. Residential pins snap to a fixed ~220 m grid (the same cell
 * every time, so repeated requests reveal nothing more); business pins stay exact.
 */
export function publicPin(categoryKey: string | undefined, lat: unknown, lng: unknown) {
  const la = Number(String(lat));
  const ln = Number(String(lng));
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return { lat: null, lng: null, approximate: false };
  if (!categoryKey || !APPROXIMATE_PIN_CATEGORIES.has(categoryKey)) return { lat: la, lng: ln, approximate: false };
  const snap = (v: number) => Number((Math.floor(v / PIN_GRID_DEGREES) * PIN_GRID_DEGREES + PIN_GRID_DEGREES / 2).toFixed(6));
  return { lat: snap(la), lng: snap(ln), approximate: true };
}

/**
 * The launch pilot county (setting launch.pilot_county, "Montserrado" at launch), or null when
 * every county is open.
 */
export async function pilotCounty(prisma: PrismaClient): Promise<{ id: string; name: string } | null> {
  const name = (await getStringSetting(prisma, 'launch.pilot_county')).trim();
  if (!name) return null;
  return prisma.county.findUnique({ where: { name }, select: { id: true, name: true } });
}
