/**
 * Shareable listing pages (REQ-SEO-001), kept free of Express and Prisma so they can be unit-tested.
 *
 * Each live listing has a stable address /l/{county}/{community}/{slug}-{id}. The listing ID at
 * the end is what finds the listing; the words before it are for people and search engines, so a
 * link keeps working (with a redirect) after the title or place changes. The page served there is
 * the web app's own index.html with the listing's title, price, place, badge and first photo in
 * Open Graph tags, which WhatsApp, Facebook and search engines read without running JavaScript.
 * Phone numbers are never written into this HTML.
 */
import { stripContactDetails } from '../listings/rules.js';

const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** "Sinkor / Old Road" → "sinkor-old-road"; accents dropped; at most `max` characters. */
export function slugify(value: string | null | undefined, max = 60): string {
  const slug = (value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= max) return slug;
  // Cut at a word boundary where possible.
  const cut = slug.slice(0, max);
  const lastDash = cut.lastIndexOf('-');
  return (lastDash > max / 2 ? cut.slice(0, lastDash) : cut).replace(/-+$/g, '');
}

export type PathParts = {
  id: string;
  title: string;
  county?: string | null;
  district?: string | null;
  community?: string | null;
};

/** The canonical path. A listing with no community uses its district, then "all". */
export function listingPath(parts: PathParts): string {
  const county = slugify(parts.county) || 'liberia';
  const place = slugify(parts.community) || slugify(parts.district) || 'all';
  const title = slugify(stripContactDetails(parts.title)) || 'listing';
  return `/l/${county}/${place}/${title}-${parts.id.toLowerCase()}`;
}

/** The listing ID from the last part of the path ("room-near-jfk-<uuid>" or just "<uuid>"). */
export function idFromSlug(slugAndId: string | undefined): string | null {
  const match = (slugAndId ?? '').match(UUID);
  return match ? match[1].toLowerCase() : null;
}

const PERIOD: Record<string, string> = { per_month: '/month', per_year: '/year', per_night: '/night', one_time: '' };

/** The same price wording as the web app: "L$4,500/month", "$25/night". */
export function priceText(amountMinor: bigint | number | string, currency: string, period: string): string {
  const whole = Number(amountMinor) / 100;
  const digits = Number.isInteger(whole) ? 0 : 2;
  const amount = whole.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${currency === 'LRD' ? 'L$' : '$'}${amount}${PERIOD[period] ?? ''}`;
}

export const badgeText = (level: string | null | undefined) =>
  level === 'certified' ? 'MonKpa Certified' : level === 'verified' ? 'Verified' : null;

/** Escapes text for HTML element content and double-quoted attributes. */
export const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Safe to show to anyone: no phone numbers or links, one line, at most `max` characters. */
export function cleanText(value: string | null | undefined, max: number): string {
  const text = stripContactDetails(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

/**
 * The preview photo: 1200 × 630 JPEG from Cloudinary (WhatsApp shows JPEG reliably, not WebP,
 * and skips large files); a local development photo is used as it is.
 */
/** The brand link-preview image the web app serves (public/brand/monkpa-share.png). */
export const brandImageUrl = (webOrigin: string) => `${webOrigin.replace(/\/$/, '')}/brand/monkpa-share.png`;

export function previewImageUrl(url: string | null | undefined): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return url.includes('/image/upload/') ? url.replace('/image/upload/', '/image/upload/f_jpg,q_auto:good,c_fill,g_auto,w_1200,h_630/') : url;
}

export type ShareListing = PathParts & {
  description?: string | null;
  priceAmountMinor: bigint | number | string;
  currency: string;
  pricePeriod: string;
  /** Badge level, already checked against an approved, unexpired verification. */
  badge?: string | null;
  categoryName?: string | null;
  photoUrl?: string | null;
};

export type PageMeta = {
  status: number;
  title: string;
  description: string;
  canonicalUrl: string | null;
  imageUrl: string | null;
  index: boolean;
  /** Plain-text lines for readers without JavaScript (search engines). */
  summary: string[];
};

const SITE = 'MonKpa';

/** Title, description and image for a live listing. `webOrigin` is the web app's address. */
export function listingMeta(listing: ShareListing, webOrigin: string, options: { index?: boolean; note?: string } = {}): PageMeta {
  const price = priceText(listing.priceAmountMinor, listing.currency, listing.pricePeriod);
  const place = [listing.community || listing.district, listing.county].filter(Boolean).join(', ');
  const badge = badgeText(listing.badge);
  const title = cleanText(listing.title, 90) || 'Listing';
  const lead = [price, place, badge ? `${badge} ✓` : null].filter(Boolean).join(' · ');
  const about = cleanText(listing.description, 160);
  const description = [options.note, lead, about].filter(Boolean).join('. ').replace(/\.\./g, '.');
  return {
    status: 200,
    title: `${title} · ${price}${place ? ` in ${listing.community || listing.district || listing.county}` : ''} | ${SITE}`,
    description: cleanText(description, 300),
    canonicalUrl: `${webOrigin.replace(/\/$/, '')}${listingPath(listing)}`,
    // No photo yet: the MonKpa brand card (1200 x 630) from the web app.
    imageUrl: previewImageUrl(listing.photoUrl) ?? brandImageUrl(webOrigin),
    index: options.index ?? true,
    summary: [title, lead, about, listing.categoryName ?? '', 'Never pay before you see the place. Call the owner from the MonKpa app.'].filter(Boolean),
  };
}

/** The page for a listing that is not live (or never existed). */
export const missingMeta = (): PageMeta => ({
  status: 404,
  title: `Listing not available | ${SITE}`,
  description: 'This listing is no longer on MonKpa. Search for rooms and other places that are available now.',
  canonicalUrl: null,
  imageUrl: null,
  index: false,
  summary: ['This listing is no longer on MonKpa.'],
});

/** The tags written into <head>. */
export function headTags(meta: PageMeta): string {
  const tag = (attr: 'property' | 'name', key: string, value: string | null) =>
    value ? `<meta ${attr}="${key}" content="${escapeHtml(value)}"/>` : '';
  const tags = [
    `<title>${escapeHtml(meta.title)}</title>`,
    tag('name', 'description', meta.description),
    meta.index ? '' : '<meta name="robots" content="noindex"/>',
    meta.canonicalUrl ? `<link rel="canonical" href="${escapeHtml(meta.canonicalUrl)}"/>` : '',
    tag('property', 'og:site_name', SITE),
    tag('property', 'og:type', 'website'),
    tag('property', 'og:title', meta.title.replace(/ \| MonKpa$/, '')),
    tag('property', 'og:description', meta.description),
    tag('property', 'og:url', meta.canonicalUrl),
    tag('property', 'og:image', meta.imageUrl),
    meta.imageUrl?.startsWith('https://') ? tag('property', 'og:image:secure_url', meta.imageUrl) : '',
    meta.imageUrl?.includes('w_1200,h_630') || meta.imageUrl?.endsWith('/brand/monkpa-share.png') ? `${tag('property', 'og:image:width', '1200')}${tag('property', 'og:image:height', '630')}` : '',
    tag('property', 'og:locale', 'en_US'),
    tag('name', 'twitter:card', meta.imageUrl ? 'summary_large_image' : 'summary'),
  ];
  return tags.filter(Boolean).join('');
}

/** A bare page used when the web app's index.html cannot be read; it sends people to the app. */
export function fallbackShell(appUrl: string): string {
  const target = escapeHtml(appUrl);
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/></head><body><div id="root"><p><a href="${target}">Open in MonKpa</a></p></div><script>location.replace(${JSON.stringify(appUrl).replace(/</g, '\\u003c')})</script></body></html>`;
}

/**
 * Puts the tags into the web app's index.html: its own <title>, description and any Open Graph,
 * Twitter or canonical tags are replaced, and a short text summary is added for readers that do
 * not run JavaScript.
 */
export function injectPage(indexHtml: string, meta: PageMeta): string {
  let html = indexHtml
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+(?:name|property)="(?:description|robots|og:[^"]*|twitter:[^"]*)"[^>]*>/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>/gi, '');
  const head = headTags(meta);
  html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${head}</head>`) : `${head}${html}`;
  const summary = `<noscript><main>${meta.summary.map((line, index) => (index === 0 ? `<h1>${escapeHtml(line)}</h1>` : `<p>${escapeHtml(line)}</p>`)).join('')}</main></noscript>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${summary}</body>`) : `${html}${summary}`;
}

