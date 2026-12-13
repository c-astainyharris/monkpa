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
  // Feature switches (spec "System Settings"): everything not in the free launch stays off.
  'feature.messaging': false,
  'feature.paid_listings': false,
  'feature.payments': false,
  'feature.booking': false,
  'feature.reviews': false,
  'feature.ai_search': false,
  'feature.agent_portal': false,
  'feature.promotions': false,
  'feature.bulk_upload': false,
  'feature.offline_cache': false,
  'feature.disputes': false,
  // REQ-NOT-001: hold non-urgent messages 22:00–06:00 Liberia time.
  'notify.quiet_hours': true,
  // End of the free year (YYYY-MM-DD); empty until launch day is fixed.
  'free_period.ends_at': '',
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

// ---------- REQ-ADM-001: what the Settings screen shows and accepts ----------

export type SettingType = 'boolean' | 'number' | 'string' | 'date';
export type SettingInfo = {
  group: 'Features' | 'Launch' | 'Listings and review' | 'Badges' | 'Contact and limits' | 'Sign-in' | 'Security';
  label: string;
  help?: string;
  min?: number;
  max?: number;
  /** Shown but not changeable from the screen (needs database access). */
  locked?: string;
};

const switchInfo = (label: string, help: string): SettingInfo => ({ group: 'Features', label, help });

export const SETTING_INFO: Record<SettingKey, SettingInfo> = {
  'feature.messaging': switchInfo('In-app chat', 'Off at launch. While off, chat routes answer 404 and no chat screens show.'),
  'feature.paid_listings': switchInfo('Pay-to-post', 'On after the free year.'),
  'feature.payments': switchInfo('Deposits and service payments', 'Needs a payment provider.'),
  'feature.booking': switchInfo('Hotel and guest-house booking', ''),
  'feature.reviews': switchInfo('Ratings after contact', ''),
  'feature.ai_search': switchInfo('Natural-language search', ''),
  'feature.agent_portal': switchInfo('Agent portal', 'Agents with 50+ listings.'),
  'feature.promotions': switchInfo('Featured listings and banners', ''),
  'feature.bulk_upload': switchInfo('Bulk upload', 'NGOs, government, school proprietors.'),
  'feature.offline_cache': switchInfo('Offline cache of recent searches', ''),
  'feature.disputes': switchInfo('Dispute resolution centre', ''),
  'free_period.ends_at': { group: 'Launch', label: 'Free period ends', help: 'Date the free year ends (extendable at the month-7 review). Empty until launch.' },
  'launch.pilot_county': { group: 'Launch', label: 'Pilot county', help: 'Only county taking listings. Empty opens every county.' },
  'moderation.review_all': { group: 'Listings and review', label: 'Review every listing before it shows', help: 'Keep on for the pilot.' },
  'listing.new_per_day_cap': { group: 'Listings and review', label: 'New listings reviewed per day', min: 1, max: 1000, help: 'The rest wait "in line for review".' },
  'listing.per_lister_cap': { group: 'Listings and review', label: 'Live listings per lister', min: 1, max: 100 },
  'listing.photos.min': { group: 'Listings and review', label: 'Fewest photos', min: 1, max: 10 },
  'listing.photos.max': { group: 'Listings and review', label: 'Most photos', min: 1, max: 20 },
  'report.scam.auto_hide': { group: 'Listings and review', label: 'Hide a listing at once on a scam report' },
  'community.adds_per_day': { group: 'Listings and review', label: 'Communities one lister may add per day', min: 0, max: 50 },
  'verified.requires_video': { group: 'Badges', label: 'Verified badge needs a walkthrough video' },
  'verification.calls_per_day': { group: 'Badges', label: 'Verification calls per day', min: 2, max: 100 },
  'contact.reveal.per_hour': { group: 'Contact and limits', label: 'Owner numbers one user may see per hour', min: 1, max: 1000 },
  'contact.reveal.per_day': { group: 'Contact and limits', label: 'Owner numbers one user may see per day', min: 1, max: 5000 },
  'sms.daily_cap_per_user': { group: 'Contact and limits', label: 'Texts per user per day (sign-in codes excluded)', min: 0, max: 50 },
  'notify.quiet_hours': { group: 'Contact and limits', label: 'Quiet hours 22:00–06:00', help: 'Messages other than sign-in codes wait until 06:00.' },
  'feedback.per_ip_per_hour': { group: 'Contact and limits', label: 'Feedback messages per address per hour', min: 1, max: 100 },
  'auth.liberia_only': { group: 'Sign-in', label: 'Liberian (+231) numbers only' },
  'otp.ttl_seconds': { group: 'Sign-in', label: 'Code lasts (seconds)', min: 60, max: 900 },
  'otp.resend_seconds': { group: 'Sign-in', label: 'Wait before a new code (seconds)', min: 10, max: 300 },
  'otp.sends_per_hour': { group: 'Sign-in', label: 'Codes per number per hour', min: 1, max: 20 },
  'otp.sends_per_day': { group: 'Sign-in', label: 'Codes per number per day', min: 1, max: 50 },
  'otp.max_attempts': { group: 'Sign-in', label: 'Wrong tries before a lock', min: 3, max: 10 },
  'otp.lock_minutes': { group: 'Sign-in', label: 'Lock length (minutes)', min: 1, max: 1440 },
  'otp.sends_per_ip_per_hour': { group: 'Sign-in', label: 'Codes per network address per hour', min: 1, max: 1000 },
  'admin.mfa_required': {
    group: 'Security',
    label: 'Staff need an authenticator code',
    help: 'Required by the specification.',
    locked: 'Cannot be turned off from this screen; it protects the screen itself.',
  },
};

export const settingType = (key: SettingKey): SettingType =>
  key === 'free_period.ends_at' ? 'date' : (typeof SETTING_DEFAULTS[key] as SettingType);

/** Read any setting with its default. */
export async function getSettingValue(prisma: PrismaClient, key: SettingKey): Promise<boolean | number | string> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  const type = settingType(key);
  const value = row?.value;
  if (type === 'boolean') return typeof value === 'boolean' ? value : Boolean(SETTING_DEFAULTS[key]);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value) ? value : Number(SETTING_DEFAULTS[key]);
  return typeof value === 'string' ? value : String(SETTING_DEFAULTS[key]);
}

/** Check a new value; returns an error message, or null when it is fine. */
export function validateSetting(key: SettingKey, value: unknown): string | null {
  const info = SETTING_INFO[key];
  switch (settingType(key)) {
    case 'boolean':
      return typeof value === 'boolean' ? null : 'Choose on or off.';
    case 'number':
      if (typeof value !== 'number' || !Number.isInteger(value)) return 'Enter a whole number.';
      if (info.min !== undefined && value < info.min) return `The smallest allowed is ${info.min}.`;
      if (info.max !== undefined && value > info.max) return `The largest allowed is ${info.max}.`;
      return null;
    case 'date':
      if (value === '') return null;
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) return 'Enter a date as YYYY-MM-DD, or leave it empty.';
      return null;
    default:
      if (typeof value !== 'string' || value.length > 80) return 'Enter up to 80 characters.';
      return null;
  }
}

/** Feature switches currently on, for GET /config (the web app hides everything else). */
export async function enabledFeatures(prisma: PrismaClient): Promise<string[]> {
  const keys = (Object.keys(SETTING_DEFAULTS) as SettingKey[]).filter((key) => key.startsWith('feature.'));
  const rows = await prisma.systemSetting.findMany({ where: { key: { in: keys } } });
  const on = new Map(rows.map((row) => [row.key, row.value === true]));
  return keys.filter((key) => on.get(key) ?? SETTING_DEFAULTS[key] === true).map((key) => key.replace('feature.', ''));
}
