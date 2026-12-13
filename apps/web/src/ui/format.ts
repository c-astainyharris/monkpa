/** Display helpers shared by the screens. Wording follows the mockups. */

const PERIOD: Record<string, string> = {
  per_month: '/month',
  per_year: '/year',
  per_night: '/night',
  one_time: '',
};

const PERIOD_WORDS: Record<string, string> = {
  per_month: '/ month',
  per_year: '/ year',
  per_night: '/ night',
  one_time: 'one-time',
};

/** Whole units with thousands separators: 2500 minor USD → "$25", 450000 minor LRD → "L$4,500". */
export function money(amountMinor: string | number | undefined, currency: string | undefined): string {
  const minor = Number(amountMinor ?? 0);
  const whole = minor / 100;
  const digits = Number.isInteger(whole) ? 0 : 2;
  const text = whole.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return currency === 'LRD' ? `L$${text}` : `$${text}`;
}

/** "$25/month". Prices are shown in the lister's currency; no silent conversion (REQ-CUR-001). */
export function priceLabel(amountMinor: string | number | undefined, currency: string | undefined, period: string | undefined) {
  return `${money(amountMinor, currency)}${PERIOD[period ?? 'per_month'] ?? ''}`;
}

/** The words after a big price on the room page: "/ month". */
export const periodWords = (period: string | undefined) => PERIOD_WORDS[period ?? 'per_month'] ?? '';

const DAY_MS = 86_400_000;

/** Whole days between a date and today, in the user's own time zone. */
export function daysAgo(iso: string | null | undefined, now = new Date()): number | null {
  if (!iso) return null;
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.max(0, Math.round((startOf(now) - startOf(then)) / DAY_MS));
}

/** "Confirmed today", "Confirmed yesterday", "Confirmed 4 days ago". */
export function confirmedLabel(iso: string | null | undefined, prefix = 'Confirmed'): string {
  const days = daysAgo(iso);
  if (days === null) return 'Not yet confirmed';
  if (days === 0) return `${prefix} today`;
  if (days === 1) return `${prefix} yesterday`;
  return `${prefix} ${days} days ago`;
}

/** "01 Mar 2027". */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** "Today, 10:14 AM" for today, otherwise "05 Dec 2026". */
export function whenLabel(iso: string): string {
  const days = daysAgo(iso);
  if (days === 0) {
    const time = new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return `Today, ${time}`;
  }
  if (days === 1) return 'Yesterday';
  return shortDate(iso);
}

// ---------- Room details (spec "Room details") ----------

export const BATHROOM: Record<string, string> = { private: 'Private', shared: 'Shared' };
export const KITCHEN: Record<string, string> = { private: 'Private', shared: 'Shared', none: 'No kitchen' };
export const WATER: Record<string, string> = { pipe: 'Pipe water', well: 'Well water', pump: 'Hand pump', none: 'No water' };
export const POWER: Record<string, string> = { lec: 'LEC', solar: 'Solar', generator: 'Generator', none: 'No current' };

export type RoomFields = {
  bathroomType?: string | null;
  kitchen?: string | null;
  waterSource?: string | null;
  power?: string | null;
  hasFence?: boolean | null;
  furnished?: boolean | null;
  advanceMonths?: number | null;
};

/** The small chips on a listing card: "Shared bath · Well water · LEC". */
export function roomChips(room: RoomFields, withFurnished = false): string[] {
  const chips: string[] = [];
  if (room.bathroomType && BATHROOM[room.bathroomType]) chips.push(`${BATHROOM[room.bathroomType]} bath`);
  if (room.waterSource && WATER[room.waterSource]) chips.push(WATER[room.waterSource]);
  if (room.power && POWER[room.power]) chips.push(POWER[room.power]);
  if (withFurnished && typeof room.furnished === 'boolean') chips.push(room.furnished ? 'Furnished' : 'Unfurnished');
  return chips;
}

/** Rows of the "Room specifications" grid; unknown values are left out, not guessed. */
export function roomSpecs(room: RoomFields): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  if (room.bathroomType && BATHROOM[room.bathroomType]) rows.push(['Bathroom', BATHROOM[room.bathroomType]]);
  if (room.kitchen && KITCHEN[room.kitchen]) rows.push(['Kitchen', KITCHEN[room.kitchen]]);
  if (room.waterSource && WATER[room.waterSource]) rows.push(['Water source', WATER[room.waterSource]]);
  if (room.power && POWER[room.power]) rows.push(['Electricity', POWER[room.power]]);
  if (typeof room.hasFence === 'boolean') rows.push(['Fence / gate', room.hasFence ? 'Yes (gated)' : 'No (open yard)']);
  if (typeof room.furnished === 'boolean') rows.push(['Furnished', room.furnished ? 'Furnished' : 'Unfurnished']);
  if (typeof room.advanceMonths === 'number') {
    rows.push(['Advance rent', room.advanceMonths === 0 ? 'None' : `${room.advanceMonths} month${room.advanceMonths === 1 ? '' : 's'}`]);
  }
  return rows;
}

/** "Red Light, Greater Monrovia · Montserrado". */
export function placeLine(listing: { community?: string; district?: string; county?: string }, withCounty = true): string {
  const local = [listing.community, listing.district].filter(Boolean).join(', ');
  if (!withCounty || !listing.county) return local || listing.county || '';
  return local ? `${local} · ${listing.county}` : listing.county;
}

// ---------- Badges ----------

export type BadgeLevel = 'verified' | 'certified' | 'none' | string | undefined;

export function badgeOf(level: BadgeLevel): { label: string; icon: 'verified' | 'workspace_premium'; className: string } | null {
  if (level === 'certified') return { label: 'MonKpa Certified', icon: 'workspace_premium', className: 'bg-light-primary text-light-on-primary' };
  if (level === 'verified') return { label: 'Verified', icon: 'verified', className: 'bg-success-container text-on-success-container' };
  return null;
}

// ---------- Verification call windows (REQ-VER-001) ----------

/** Call windows are shown in Liberia time (GMT, no daylight saving). */
const LIBERIA = 'Africa/Monrovia';
export function windowLabel(startsAt: string, endsAt?: string) {
  const start = new Date(startsAt);
  const end = endsAt ? new Date(endsAt) : new Date(start.getTime() + 2 * 3_600_000);
  const day = start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: LIBERIA });
  const time = (date: Date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: LIBERIA });
  return `${day} · ${time(start)} – ${time(end)}`;
}
