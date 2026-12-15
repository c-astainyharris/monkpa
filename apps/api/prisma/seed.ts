import dotenv from 'dotenv';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { SETTING_DEFAULTS } from '../src/settings.js';
import { CATEGORY_FIELDS } from '../src/modules/listings/fields.js';
import { normalizePhone } from '../src/modules/auth/phone.js';
import { mediaConfig } from '../src/modules/media/media.js';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { COUNTIES, GREATER_MONROVIA_COMMUNITIES } from './data/gazetteer.js';
import { TOWNS } from './data/towns.js';
import { MONTSERRADO } from './data/montserrado.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, '../../../.env') });

const p = new PrismaClient();
const DAY_MS = 86_400_000;

// Roles from the spec's "Users, roles and journeys" table. super_admin is the founder at launch.
const ROLES = ['seeker', 'lister', 'super_admin', 'admin', 'moderator', 'field_agent', 'bulk_uploader'];

// [key, label, enabled, confirmDays, hideDays, expireDays] — the spec's freshness table.
const CATEGORIES = [
  ['empty_single_room', 'Empty single room', true, 14, 21, 45],
  ['apartment', 'Apartment', true, 14, 21, 45],
  ['whole_house', 'Whole house', true, 14, 21, 45],
  ['shop', 'Shop', true, 14, 21, 45],
  ['office', 'Office space', true, 14, 21, 45],
  ['hotel', 'Hotel', true, 30, 60, 120],
  ['guest_house', 'Guest house', true, 30, 60, 120],
  ['restaurant', 'Restaurant', true, 90, 120, 365],
  ['cook_shop', 'Cook shop', true, 90, 120, 365],
  ['land', 'Land', false, 30, 45, 90],
  ['school', 'School', false, 30, 45, 90],
  ['park', 'Park', false, 30, 45, 90],
  ['event_centre', 'Event centre', false, 30, 45, 90],
] as const;

// Feature switches, named exactly as in the spec's System Settings table. All off at launch.
// Feature switches (feature.*) are in SETTING_DEFAULTS with the other settings.

// Earlier seeds used these names; they are not the spec's and nothing reads them.
const RETIRED_KEYS = ['feature.promoted_listings', 'feature.offline_mode'];

/**
 * Sample rooms for local development, so search, the room page, saved rooms and contact
 * history have something to show. Each says it is a sample. In development (MEDIA_MODE=local)
 * each gets the real house photos in prisma/data/sample-photos (first photo is the cover).
 * Not seeded in production.
 */
const DEMO_LISTINGS = [
  {
    title: 'Spacious single room in Paynesville',
    community: 'Red Light',
    photos: [
      ['red-light-sitting-room.jpg', 1200, 800],
      ['red-light-outside.jpg', 1200, 800],
    ],
    lat: 6.2853,
    lng: -10.7058,
    priceAmountMinor: 2500,
    currency: 'USD',
    bathroomType: 'shared',
    kitchen: 'shared',
    waterSource: 'well',
    power: 'lec',
    hasFence: true,
    furnished: false,
    advanceMonths: 3,
    confirmedDaysAgo: 2,
    level: null,
  },
  {
    title: 'Self-contained room off Duport Road',
    community: 'Duport Road South',
    photos: [
      ['duport-room.jpg', 1200, 800],
      ['duport-outside.jpg', 1200, 900],
      ['duport-bathroom.jpg', 1024, 768],
    ],
    lat: 6.2766,
    lng: -10.7324,
    priceAmountMinor: 4500,
    currency: 'USD',
    bathroomType: 'private',
    kitchen: 'private',
    waterSource: 'pipe',
    power: 'solar',
    hasFence: true,
    furnished: false,
    advanceMonths: 6,
    confirmedDaysAgo: 0,
    level: 'certified',
  },
  {
    title: 'Single room with shared bathroom near ELWA',
    community: 'King Gray-ELWA',
    photos: [
      ['elwa-room.jpg', 1200, 800],
      ['elwa-outside.jpg', 592, 444],
      ['elwa-house.jpg', 1024, 768],
    ],
    lat: 6.2442,
    lng: -10.6995,
    priceAmountMinor: 450000,
    currency: 'LRD',
    bathroomType: 'shared',
    kitchen: 'none',
    waterSource: 'well',
    power: 'generator',
    hasFence: true,
    furnished: false,
    advanceMonths: 3,
    confirmedDaysAgo: 4,
    level: 'verified',
  },
] as const;

const sampleDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'sample-photos');

/** The drawn pictures earlier seeds attached; replaced by the photos above when found. */
const OLD_DRAWN = ['1-room', '2-outside', '3-bathroom', '4-compound'];

/**
 * Copy the sample photos into the local uploads folder and attach them, when the listing has
 * none (or only the drawn pictures of earlier seeds). Only with MEDIA_MODE=local: production
 * photos live on Cloudinary.
 */
async function seedSamplePhotos(listingId: string, photos: ReadonlyArray<readonly [string, number, number]>) {
  let media: ReturnType<typeof mediaConfig>;
  try {
    media = mediaConfig();
  } catch {
    return;
  }
  if (media.mode !== 'local') return;
  const prefix = `local/listings/${listingId}/`;
  const existing = await p.listingMedia.findMany({ where: { listingId }, select: { id: true, cloudinaryPublicId: true } });
  const drawn = existing.filter((row) => row.cloudinaryPublicId.startsWith(prefix) && OLD_DRAWN.some((scene) => row.cloudinaryPublicId.endsWith(`-${scene}.jpg`)));
  if (drawn.length && drawn.length === existing.length) {
    await p.listingMedia.deleteMany({ where: { id: { in: drawn.map((row) => row.id) } } });
  } else if (existing.length > 0) {
    return;
  }
  const dir = path.join(media.localDir, 'listings', listingId);
  await mkdir(dir, { recursive: true });
  for (const [index, [file, width, height]] of photos.entries()) {
    const bytes = await readFile(path.join(sampleDir, file));
    await writeFile(path.join(dir, file), bytes);
    await p.listingMedia.create({
      data: {
        listingId,
        kind: 'photo',
        cloudinaryPublicId: `local/listings/${listingId}/${file}`,
        secureUrl: `${media.publicBaseUrl}/media/listings/${listingId}/${file}`,
        sortOrder: index,
        width,
        height,
        bytes: bytes.length,
        format: 'jpg',
      },
    });
  }
}

async function seedDemoListings(ownerId: string, categoryId: number, countyId: string, districtId: string) {
  for (const demo of DEMO_LISTINGS) {
    const community = await p.community.findUnique({ where: { districtId_name: { districtId, name: demo.community } } });
    if (!community) continue;
    const confirmed = new Date(Date.now() - demo.confirmedDaysAgo * DAY_MS);
    const details = {
      bathroomType: demo.bathroomType,
      kitchen: demo.kitchen,
      waterSource: demo.waterSource,
      power: demo.power,
      hasFence: demo.hasFence,
      furnished: demo.furnished,
      advanceMonths: demo.advanceMonths,
    };
    let listing = await p.listing.findFirst({ where: { title: demo.title, ownerId } });
    if (listing) {
      // Fill room details added after the listing was first seeded; leave everything else alone.
      if (listing.waterSource === null && listing.power === null) {
        listing = await p.listing.update({ where: { id: listing.id }, data: details });
      }
    } else {
      listing = await p.listing.create({
        data: {
          ownerId,
          categoryId,
          countyId,
          districtId,
          communityId: community.id,
          lat: demo.lat,
          lng: demo.lng,
          title: demo.title,
          description: 'Sample listing for local development. Confirm details with the owner before making any payment.',
          priceAmountMinor: demo.priceAmountMinor,
          currency: demo.currency,
          pricePeriod: 'per_month',
          status: 'active',
          lastConfirmedAt: confirmed,
          confirmDueAt: new Date(confirmed.getTime() + 14 * DAY_MS),
          expiresAt: new Date(confirmed.getTime() + 45 * DAY_MS),
          ...details,
        },
      });
      await p.listingStatusHistory.create({
        data: { listingId: listing.id, fromStatus: 'pending', toStatus: 'active', actorId: ownerId, reasonCode: 'seed', requestId: randomUUID() },
      });
    }

    await seedSamplePhotos(listing.id, demo.photos);

    // Verified lasts 60 days and Certified 90 (spec "Verification").
    if (demo.level && !(await p.verification.findFirst({ where: { listingId: listing.id, status: 'approved' } }))) {
      const decided = new Date(Date.now() - 8 * DAY_MS);
      const days = demo.level === 'certified' ? 90 : 60;
      await p.verification.create({
        data: {
          listingId: listing.id,
          level: demo.level,
          status: 'approved',
          decidedAt: decided,
          expiresAt: new Date(decided.getTime() + days * DAY_MS),
          evidence: {
            sample: true,
            photosReviewed: true,
            videoReviewed: true,
            adminCallAt: decided.toISOString(),
            ownershipChecked: true,
            ...(demo.level === 'certified' ? { fieldVisitAt: decided.toISOString() } : {}),
          },
        },
      });
      await p.listing.update({ where: { id: listing.id }, data: { verificationLevel: demo.level } });
    }
  }
}

async function main() {
  for (const key of ROLES) await p.role.upsert({ where: { key }, update: {}, create: { key } });

  await seedGazetteer();

  // REQ-CAT-001: each category's group and field list. Re-running the seed refreshes the field
  // lists (they live in code); the name, order, freshness days and on/off stay as the super
  // admin set them on the Locations & Categories screen.
  for (const [index, [key, label, enabled, confirmDays, hideDays, expireDays]] of CATEGORIES.entries()) {
    const { group, fields } = CATEGORY_FIELDS[key];
    await p.category.upsert({
      where: { key },
      update: { groupKey: group, fields },
      create: { key, enabled, label, confirmDays, hideDays, expireDays, groupKey: group, sortOrder: index, fields },
    });
  }

  const user = await p.user.upsert({
    where: { phoneE164: '+2317700000000' },
    update: {},
    create: { phoneE164: '+2317700000000', phoneVerifiedAt: new Date(), profile: { create: { displayName: 'Demo Lister' } } },
  });
  const listerRole = await p.role.findUnique({ where: { key: 'lister' } });
  if (listerRole) {
    await p.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: listerRole.id } },
      update: {},
      create: { userId: user.id, roleId: listerRole.id },
    });
  }

  // Development super admin, for testing gazetteer edits with the X-Dev-User-Id header.
  const founder = await p.user.upsert({
    where: { phoneE164: '+2317700000001' },
    update: {},
    create: { phoneE164: '+2317700000001', phoneVerifiedAt: new Date(), profile: { create: { displayName: 'Demo Super Admin' } } },
  });
  const superAdminRole = await p.role.findUniqueOrThrow({ where: { key: 'super_admin' } });
  await p.userRole.upsert({
    where: { userId_roleId: { userId: founder.id, roleId: superAdminRole.id } },
    update: {},
    create: { userId: founder.id, roleId: superAdminRole.id },
  });

  // The founder's real number as super admin: set SUPER_ADMIN_PHONE (for example 0770123456)
  // in .env and run the seed, then sign in with that number to open /admin.
  const founderPhone = process.env.SUPER_ADMIN_PHONE?.trim();
  if (founderPhone) {
    const parsed = normalizePhone(founderPhone, true);
    if (!parsed.ok) throw new Error(`SUPER_ADMIN_PHONE is not a Liberian number: ${founderPhone}`);
    const e164 = parsed.e164;
    const owner = await p.user.upsert({ where: { phoneE164: e164 }, update: {}, create: { phoneE164: e164 } });
    await p.userRole.upsert({
      where: { userId_roleId: { userId: owner.id, roleId: superAdminRole.id } },
      update: {},
      create: { userId: owner.id, roleId: superAdminRole.id },
    });
    console.log(`Super admin role given to ${e164}.`);
  }

  const room = await p.category.findUnique({ where: { key: 'empty_single_room' } });
  const montserrado = await p.county.findUniqueOrThrow({ where: { name: 'Montserrado' } });
  const greaterMonrovia = await p.district.findUniqueOrThrow({
    where: { countyId_name: { countyId: montserrado.id, name: 'Greater Monrovia' } },
  });
  // Sample listings are for development and demos, never production.
  if (room && process.env.NODE_ENV !== 'production') await seedDemoListings(user.id, room.id, montserrado.id, greaterMonrovia.id);

  // Launch values for moderation, caps and limits. Existing rows are left as an admin set them.
  for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
    await p.systemSetting.upsert({ where: { key }, update: {}, create: { key, value } });
  }
  await p.systemSetting.deleteMany({ where: { key: { in: RETIRED_KEYS } } });

  console.log(`Seed complete. Demo lister id: ${user.id}. Demo super admin id: ${founder.id}.`);
}

// Districts an earlier seed created that are not official districts. Their communities and
// listings move to the official district, then the old row is removed.
const LEGACY_DISTRICTS: Record<string, Record<string, string>> = {
  Montserrado: { Paynesville: 'Greater Monrovia' }, // Paynesville is a city inside Greater Monrovia District
  Bong: { Gbarnga: 'Jorquelleh' }, // Gbarnga is a city inside Jorquelleh District
};

/** Add a place, or fill its aliases if it has none yet. Never overwrites a super admin's edits. */
async function ensureAliases(current: unknown, aliases: string[], update: (aliases: string[]) => Promise<unknown>) {
  if (aliases.length && (!Array.isArray(current) || current.length === 0)) await update(aliases);
}

async function seedGazetteer() {
  for (const county of COUNTIES) {
    const existing = await p.county.findUnique({ where: { name: county.name } });
    const row = existing ?? (await p.county.create({ data: { name: county.name, aliases: county.aliases } }));
    if (existing) await ensureAliases(existing.aliases, county.aliases, (aliases) => p.county.update({ where: { id: row.id }, data: { aliases } }));

    for (const district of county.districts) {
      const found = await p.district.findUnique({ where: { countyId_name: { countyId: row.id, name: district.name } } });
      if (!found) {
        await p.district.create({ data: { countyId: row.id, name: district.name, aliases: district.aliases } });
      } else {
        await ensureAliases(found.aliases, district.aliases, (aliases) => p.district.update({ where: { id: found.id }, data: { aliases } }));
      }
    }
  }

  const montserrado = await p.county.findUniqueOrThrow({ where: { name: 'Montserrado' } });
  const greaterMonrovia = await p.district.findUniqueOrThrow({
    where: { countyId_name: { countyId: montserrado.id, name: 'Greater Monrovia' } },
  });
  await moveLegacyDistricts();

  for (const community of GREATER_MONROVIA_COMMUNITIES) {
    const found = await p.community.findUnique({
      where: { districtId_name: { districtId: greaterMonrovia.id, name: community.name } },
    });
    if (!found) {
      await p.community.create({ data: { districtId: greaterMonrovia.id, name: community.name, aliases: community.aliases } });
    } else {
      await ensureAliases(found.aliases, community.aliases, (aliases) => p.community.update({ where: { id: found.id }, data: { aliases } }));
    }
  }

  // Towns outside Greater Monrovia, so every county has places to choose.
  for (const town of TOWNS) {
    const county = await p.county.findUnique({ where: { name: town.county } });
    const district = county && (await p.district.findUnique({ where: { countyId_name: { countyId: county.id, name: town.district } } }));
    if (!district) {
      console.warn(`Skipped ${town.name}: no district ${town.district} in ${town.county}.`);
      continue;
    }
    const found = await p.community.findUnique({ where: { districtId_name: { districtId: district.id, name: town.name } } });
    if (!found) {
      await p.community.create({ data: { districtId: district.id, name: town.name, aliases: town.aliases, lat: town.lat, lng: town.lng } });
    } else {
      await ensureAliases(found.aliases, town.aliases, (aliases) => p.community.update({ where: { id: found.id }, data: { aliases } }));
      if (found.lat === null && town.lat !== undefined) await p.community.update({ where: { id: found.id }, data: { lat: town.lat, lng: town.lng } });
    }
  }

  // Montserrado, the pilot county (NEC 2023 list). A community seeded earlier under another
  // Montserrado district moves to the district NEC gives (Louisiana was under St. Paul River).
  {
    for (const place of MONTSERRADO) {
      const district = await p.district.findUnique({ where: { countyId_name: { countyId: montserrado.id, name: place.district } } });
      if (!district) {
        console.warn(`Skipped ${place.name}: no district ${place.district} in Montserrado.`);
        continue;
      }
      const aliases = [...(place.aliases ?? []), place.area].filter((alias) => alias.toLowerCase() !== place.name.toLowerCase());
      let found = await p.community.findUnique({ where: { districtId_name: { districtId: district.id, name: place.name } } });
      if (!found) {
        const elsewhere = await p.community.findFirst({ where: { name: place.name, district: { countyId: montserrado.id }, NOT: { districtId: district.id } } });
        if (elsewhere) {
          found = await p.community.update({ where: { id: elsewhere.id }, data: { districtId: district.id } });
          await p.listing.updateMany({ where: { communityId: elsewhere.id }, data: { districtId: district.id } });
        }
      }
      if (!found) {
        await p.community.create({ data: { districtId: district.id, name: place.name, aliases, lat: place.lat, lng: place.lng } });
      } else {
        const current = found;
        const have = Array.isArray(current.aliases) ? (current.aliases as string[]) : [];
        const merged = [...have, ...aliases.filter((alias) => !have.some((old) => old.toLowerCase() === alias.toLowerCase()))];
        if (merged.length !== have.length) await p.community.update({ where: { id: current.id }, data: { aliases: merged } });
        if (current.lat === null && place.lat !== undefined) await p.community.update({ where: { id: current.id }, data: { lat: place.lat, lng: place.lng } });
      }
    }
  }

  const [counties, districts, communities] = await Promise.all([p.county.count(), p.district.count(), p.community.count()]);
  console.log(`Gazetteer: ${counties} counties, ${districts} districts, ${communities} communities.`);
}

async function moveLegacyDistricts() {
  for (const [countyName, moves] of Object.entries(LEGACY_DISTRICTS)) {
    const county = await p.county.findUnique({ where: { name: countyName } });
    if (!county) continue;
    for (const [legacyName, targetName] of Object.entries(moves)) {
      const legacy = await p.district.findUnique({ where: { countyId_name: { countyId: county.id, name: legacyName } } });
      if (!legacy) continue;
      const target = await p.district.findUniqueOrThrow({ where: { countyId_name: { countyId: county.id, name: targetName } } });
      await p.$transaction(async (tx) => {
        for (const community of await tx.community.findMany({ where: { districtId: legacy.id } })) {
          const twin = await tx.community.findUnique({ where: { districtId_name: { districtId: target.id, name: community.name } } });
          if (twin) {
            await tx.listing.updateMany({ where: { communityId: community.id }, data: { communityId: twin.id, districtId: target.id } });
            await tx.community.delete({ where: { id: community.id } });
          } else {
            await tx.community.update({ where: { id: community.id }, data: { districtId: target.id } });
          }
        }
        await tx.listing.updateMany({ where: { districtId: legacy.id }, data: { districtId: target.id } });
        await tx.district.delete({ where: { id: legacy.id } });
      });
      console.log(`Moved legacy district ${legacyName} (${countyName}) into ${targetName}.`);
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => p.$disconnect());
