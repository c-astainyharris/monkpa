import { createHmac } from 'node:crypto';

/**
 * REQ-DASH-001 rules, kept pure for unit tests: "views counted once per session per day, bots
 * excluded; 'Call taps' and 'WhatsApp taps' labelled as taps, not calls."
 */

const DAY_MS = 86_400_000;

/**
 * Crawlers, link previews and scripts. A view is also sent by the page's own script, so most
 * bots never run it; this catches the ones that do (and empty user agents).
 */
const BOT = /bot\b|bot\/|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|slack|skype|embedly|vkshare|pinterest|lighthouse|pagespeed|headless|phantom|puppeteer|playwright|selenium|curl\/|wget|python-|go-http|java\/|okhttp|axios|node-fetch|postman|insomnia|httpclient|monitor|uptime|pingdom/i;

export function isBot(userAgent: string | undefined | null): boolean {
  if (!userAgent || userAgent.trim().length < 10) return true;
  return BOT.test(userAgent);
}

/** A stable, anonymous key for "this viewer": a hash, never the user id or cookie itself. */
export function viewerHash(secret: string, viewer: { userId?: string | null; visitorId?: string | null }): string | null {
  const raw = viewer.userId ? `u:${viewer.userId}` : viewer.visitorId ? `v:${viewer.visitorId}` : null;
  return raw ? createHmac('sha256', secret).update(`view:${raw}`).digest('hex') : null;
}

/** The UTC day (Liberia is GMT), as a Date at midnight. */
export function dayOf(time: Date): Date {
  return new Date(Date.UTC(time.getUTCFullYear(), time.getUTCMonth(), time.getUTCDate()));
}

export const isoDay = (time: Date) => dayOf(time).toISOString().slice(0, 10);

export type DayPoint = { day: string; views: number; reveals: number; callTaps: number; whatsappTaps: number };

/** One row per day for the last `days` days (oldest first), zeros where nothing happened. */
export function daySeries(days: number, now: Date, views: Array<{ day: Date; count: number }>, contacts: Array<{ createdAt: Date; kind: string }>): DayPoint[] {
  const today = dayOf(now).getTime();
  const points = new Map<string, DayPoint>();
  for (let index = days - 1; index >= 0; index -= 1) {
    const day = new Date(today - index * DAY_MS).toISOString().slice(0, 10);
    points.set(day, { day, views: 0, reveals: 0, callTaps: 0, whatsappTaps: 0 });
  }
  for (const row of views) {
    const point = points.get(isoDay(row.day));
    if (point) point.views += row.count;
  }
  for (const event of contacts) {
    const point = points.get(isoDay(event.createdAt));
    if (!point) continue;
    if (event.kind === 'reveal') point.reveals += 1;
    else if (event.kind === 'call_tap') point.callTaps += 1;
    else if (event.kind === 'whatsapp_tap') point.whatsappTaps += 1;
  }
  return [...points.values()];
}

export function totals(points: DayPoint[]) {
  return points.reduce(
    (sum, point) => ({
      views: sum.views + point.views,
      reveals: sum.reveals + point.reveals,
      callTaps: sum.callTaps + point.callTaps,
      whatsappTaps: sum.whatsappTaps + point.whatsappTaps,
    }),
    { views: 0, reveals: 0, callTaps: 0, whatsappTaps: 0 },
  );
}

/** The wording the spec asks for, shared with the screens. */
export const TAP_NOTE = 'Call taps and WhatsApp taps count seekers opening your contact, not completed phone conversations.';
