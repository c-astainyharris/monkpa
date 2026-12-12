import type { PrismaClient } from '@prisma/client';

/**
 * Launch defaults from the spec's System Settings and "Settings that keep one person in
 * control" tables. A row in SystemSetting overrides the default; the seed writes these rows.
 */
export const SETTING_DEFAULTS = {
  'moderation.review_all': true,
  'listing.new_per_day_cap': 50,
  'listing.per_lister_cap': 3,
  'listing.photos.min': 3,
  'listing.photos.max': 5,
  'verified.requires_video': true,
  'report.scam.auto_hide': true,
  'admin.mfa_required': true,
  'contact.reveal.per_hour': 30,
  'contact.reveal.per_day': 100,
  'verification.calls_per_day': 10,
  'sms.daily_cap_per_user': 5,
  // REQ-AUTH-001 sign-in rules (spec "Sign-in" table).
  'auth.liberia_only': true,
  'otp.ttl_seconds': 300,
  'otp.resend_seconds': 30,
  'otp.sends_per_hour': 5,
  'otp.sends_per_day': 10,
  'otp.max_attempts': 5,
  'otp.lock_minutes': 15,
  // Not fixed by the spec ("per-IP limits"); guards against SMS pumping from one address.
  'otp.sends_per_ip_per_hour': 30,
  // Launch pilot: listings are taken only in this county, and the site opens on it. An empty
  // value opens every county.
  'launch.pilot_county': 'Montserrado',
  // Lister-added communities and feedback (anti-spam).
  'community.adds_per_day': 5,
  'feedback.per_ip_per_hour': 5,
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;

export async function getNumberSetting(prisma: PrismaClient, key: SettingKey): Promise<number> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  const value = row?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : Number(SETTING_DEFAULTS[key]);
}

export async function getBooleanSetting(prisma: PrismaClient, key: SettingKey): Promise<boolean> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  return typeof row?.value === 'boolean' ? row.value : Boolean(SETTING_DEFAULTS[key]);
}

export async function getStringSetting(prisma: PrismaClient, key: SettingKey): Promise<string> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  return typeof row?.value === 'string' ? row.value : String(SETTING_DEFAULTS[key]);
}
