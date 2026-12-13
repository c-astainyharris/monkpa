/**
 * Bulk upload (feature.bulk_upload): read a spreadsheet saved as CSV and turn each row into a
 * draft listing. Pure functions, kept here for unit tests.
 */
import type { CategoryField } from '../listings/fields.js';
import { foldName } from '../locations/names.js';

export const MAX_ROWS = 200;
export const BASE_COLUMNS = ['title', 'description', 'price', 'currency', 'price_period', 'county', 'district', 'community', 'lat', 'lng'] as const;

/** RFC 4180 CSV: commas, quotes, doubled quotes, CRLF; a UTF-8 BOM is dropped. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export const headerKey = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** Template header for a category: the base columns, then the category's own fields. */
export function templateHeader(fields: CategoryField[]): string[] {
  return [...BASE_COLUMNS, ...fields.map((field) => field.key)];
}

const YES = new Set(['yes', 'y', 'true', '1']);
const NO = new Set(['no', 'n', 'false', '0']);
const PERIODS: Record<string, string> = { month: 'per_month', monthly: 'per_month', per_month: 'per_month', year: 'per_year', yearly: 'per_year', per_year: 'per_year', night: 'per_night', nightly: 'per_night', per_night: 'per_night', once: 'one_time', one_time: 'one_time', sale: 'one_time' };

export type Gazetteer = {
  counties: Array<{ id: string; name: string }>;
  districts: Array<{ id: string; name: string; countyId: string }>;
  communities: Array<{ id: string; name: string; aliases: string[]; districtId: string; lat: number | null; lng: number | null }>;
};
export type RowError = { field: string; message: string };
export type RowBody = {
  categoryKey: string;
  countyId: string;
  districtId?: string;
  communityId?: string;
  lat: number;
  lng: number;
  title: string;
  description: string;
  priceAmountMinor: number;
  currency: 'USD' | 'LRD';
  pricePeriod: 'per_month' | 'per_year' | 'per_night' | 'one_time';
  details: Record<string, string | number | boolean | null>;
};

/** One CSV row (keyed by header) → the create-listing body, or the problems with it. */
export function rowToBody(categoryKey: string, fields: CategoryField[], row: Record<string, string>, gaz: Gazetteer): { ok: true; body: RowBody } | { ok: false; errors: RowError[] } {
  const errors: RowError[] = [];
  const get = (key: string) => (row[key] ?? '').trim();
  const price = Number(get('price').replace(/[$,\s]|usd|lrd|l\$/gi, ''));
  if (!Number.isFinite(price) || price <= 0) errors.push({ field: 'price', message: 'Price must be a number above 0.' });
  const currencyRaw = get('currency').toUpperCase().replace('LD', 'LRD').replace('LRRD', 'LRD');
  const currency = currencyRaw === 'LRD' ? 'LRD' : currencyRaw === 'USD' || currencyRaw === '' || currencyRaw === 'US$' || currencyRaw === '$' ? 'USD' : null;
  if (!currency) errors.push({ field: 'currency', message: 'Currency is USD or LRD.' });
  const period = PERIODS[headerKey(get('price_period') || 'month')];
  if (!period) errors.push({ field: 'price_period', message: 'Price period is month, year, night or once.' });

  const county = gaz.counties.find((c) => foldName(c.name) === foldName(get('county')));
  if (!county) errors.push({ field: 'county', message: `Unknown county “${get('county')}”.` });
  const district = county ? gaz.districts.find((d) => d.countyId === county.id && foldName(d.name) === foldName(get('district'))) : undefined;
  if (county && get('district') && !district) errors.push({ field: 'district', message: `Unknown district “${get('district')}” in ${county.name}.` });
  const wanted = foldName(get('community'));
  const community = wanted
    ? gaz.communities.find((c) => (!district || c.districtId === district.id) && gaz.districts.some((d) => d.id === c.districtId && d.countyId === county?.id) && [c.name, ...c.aliases].some((name) => foldName(name) === wanted))
    : undefined;
  if (wanted && county && !community) errors.push({ field: 'community', message: `Unknown community “${get('community')}”.` });

  let lat = Number(get('lat'));
  let lng = Number(get('lng'));
  if ((!get('lat') || !get('lng')) && community?.lat != null && community.lng != null) {
    lat = community.lat;
    lng = community.lng;
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (!get('lat') && !community?.lat)) errors.push({ field: 'lat', message: 'Add lat and lng (or a community with a known centre).' });

  const details: Record<string, string | number | boolean | null> = {};
  for (const field of fields) {
    const raw = get(field.key);
    if (!raw) continue;
    if (field.type === 'boolean') {
      const v = raw.toLowerCase();
      if (YES.has(v)) details[field.key] = true;
      else if (NO.has(v)) details[field.key] = false;
      else errors.push({ field: field.key, message: `${field.label} is yes or no.` });
    } else if (field.type === 'integer') {
      const n = Number(raw);
      if (Number.isInteger(n)) details[field.key] = n;
      else errors.push({ field: field.key, message: `${field.label} is a whole number.` });
    } else if (field.type === 'select') {
      const option = field.options?.find((o) => o.value === raw.toLowerCase() || foldName(o.label) === foldName(raw));
      if (option) details[field.key] = option.value;
      else errors.push({ field: field.key, message: `${field.label}: use one of ${field.options?.map((o) => o.value).join(', ')}.` });
    } else details[field.key] = raw.slice(0, 300);
  }
  const title = get('title');
  const description = get('description');
  if (title.length < 10 || title.length > 80) errors.push({ field: 'title', message: 'Title is 10 to 80 characters.' });
  if (description.length < 30) errors.push({ field: 'description', message: 'Description is at least 30 characters.' });
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    body: {
      categoryKey,
      countyId: county!.id,
      ...(community ? { communityId: community.id, districtId: community.districtId } : district ? { districtId: district.id } : {}),
      lat,
      lng,
      title,
      description,
      priceAmountMinor: Math.round(price * 100),
      currency: currency!,
      pricePeriod: period as RowBody['pricePeriod'],
      details,
    },
  };
}
