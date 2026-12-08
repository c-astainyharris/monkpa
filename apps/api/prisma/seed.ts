import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
  path: path.resolve(currentDir, "../../../.env"),
});

const p = new PrismaClient();
async function main() {
    const roles = ['seeker', 'lister', 'admin', 'field_agent']; for (const key of roles) await p.role.upsert({ where: { key }, update: {}, create: { key } });
    const counties = ['Bomi', 'Bong', 'Gbarpolu', 'Grand Bassa', 'Grand Cape Mount', 'Grand Gedeh', 'Grand Kru', 'Lofa', 'Margibi', 'Maryland', 'Montserrado', 'Nimba', 'River Cess', 'River Gee', 'Sinoe'];
    for (const name of counties) await p.county.upsert({ where: { name }, update: {}, create: { name } });
    const mont = p.county.findUnique({ where: { name: 'Montserrado' } }); const c = await mont; if (c) { for (const d of ['Paynesville', 'Greater Monrovia', 'Careysburg', 'Todee']) await p.district.upsert({ where: { countyId_name: { countyId: c.id, name: d } }, update: {}, create: { countyId: c.id, name: d } }); }
    const bong = await p.county.findUnique({ where: { name: 'Bong' } }); if (bong) await p.district.upsert({ where: { countyId_name: { countyId: bong.id, name: 'Gbarnga' } }, update: {}, create: { countyId: bong.id, name: 'Gbarnga' } });
    const categories = [['empty_single_room', 'Empty single room', true], ['apartment', 'Apartment', true], ['whole_house', 'Whole house', true], ['shop', 'Shop', true], ['office', 'Office space', true], ['hotel', 'Hotel', true], ['guest_house', 'Guest house', true], ['restaurant', 'Restaurant', true], ['cook_shop', 'Cook shop', true], ['land', 'Land', false], ['school', 'School', false], ['park', 'Park', false], ['event_centre', 'Event centre', false]] as const;
    for (const [key, label, enabled] of categories) await p.category.upsert({ where: { key }, update: { label, enabled }, create: { key, label, enabled } });
    const user = await p.user.upsert({ where: { phoneE164: '+2317700000000' }, update: {}, create: { phoneE164: '+2317700000000', phoneVerifiedAt: new Date(), profile: { create: { displayName: 'Demo Lister' } } } });
    const room = await p.category.findUnique({ where: { key: 'empty_single_room' } }); const district = c ? await p.district.findFirst({ where: { countyId: c.id, name: 'Paynesville' } }) : null; let community = null; if (district) community = await p.community.upsert({ where: { districtId_name: { districtId: district.id, name: 'Red Light' } }, update: {}, create: { districtId: district.id, name: 'Red Light' } });
    if (room && !await p.listing.findFirst({ where: { title: 'Spacious single room in Paynesville' } })) await p.listing.create({ data: { ownerId: user.id, categoryId: room.id, communityId: community?.id, title: 'Spacious single room in Paynesville', description: 'Sample listing for local development. Confirm details with the owner before making any payment.', priceAmount: 2500, currency: 'USD', pricePeriod: 'per_month', status: 'active', lastConfirmedAt: new Date() } });
    await p.systemSetting.upsert({ where: { key: 'feature.messaging' }, update: {}, create: { key: 'feature.messaging', value: false } });
    for (const k of ['feature.payments', 'feature.booking', 'feature.reviews', 'feature.ai_search', 'feature.agent_portal', 'feature.promoted_listings', 'feature.bulk_upload', 'feature.offline_mode', 'feature.disputes']) await p.systemSetting.upsert({ where: { key: k }, update: {}, create: { key: k, value: false } });
}
main().catch(e => { console.error(e); process.exit(1) }).finally(() => p.$disconnect());
