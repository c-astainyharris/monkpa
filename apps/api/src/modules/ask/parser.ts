/**
 * AI search (feature.ai_search): a built-in parser that turns a plain question ("2 bedroom in
 * Sinkor under $200") into the ordinary search filters. No outside service is called, and the
 * answer is always the normal search over real listings: the parser only chooses filters.
 * Words it does not understand are listed back to the reader rather than guessed.
 */
import { foldName } from '../locations/names.js';

export type Place = { id: string; name: string; aliases: string[]; kind: 'community' | 'district'; districtId?: string };
export type Understood = {
  category?: string;
  bedrooms?: number;
  priceMin?: number;
  priceMax?: number;
  currency?: 'USD' | 'LRD';
  dealType?: 'rent' | 'lease' | 'sale';
  furnished?: boolean;
  waterSource?: 'pipe' | 'well' | 'pump';
  power?: 'lec' | 'solar' | 'generator';
  hasFence?: boolean;
  kitchen?: 'private';
  bathroomType?: 'private' | 'shared';
  verifiedOnly?: boolean;
  communityId?: string;
  districtId?: string;
  place?: string;
};

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, single: 1 };

// Longest phrases first so "guest house" wins over "house".
const CATEGORY_WORDS: Array<[RegExp, string]> = [
  [/\bguest\s*-?\s*houses?\b|\bguesthouses?\b|\bmotels?\b/, 'guest_house'],
  [/\bcook\s*-?\s*shops?\b|\bcookshops?\b|\bchop\s*bars?\b/, 'cook_shop'],
  [/\bhotels?\b/, 'hotel'],
  [/\brestaurants?\b|\bplaces? to eat\b|\bfood\b/, 'restaurant'],
  [/\boffices?\b|\boffice space\b/, 'office'],
  [/\bshops?\b|\bstores?\b|\bstalls?\b/, 'shop'],
  [/\bapartments?\b|\bflats?\b|\bapt\b/, 'apartment'],
  [/\bland\b|\blots?\b|\bplots?\b/, 'land'],
  [/\bwhole\s+house\b|\bhouses?\b|\bhomes?\b|\bbungalows?\b/, 'whole_house'],
  [/\bself[\s-]*contained\b|\bsingle\s+rooms?\b|\brooms?\b|\bone\s+room\b/, 'empty_single_room'],
];

type Rule = { re: RegExp; apply: (u: Understood) => void; label: (u: Understood) => string };
const RULES: Rule[] = [
  { re: /\bfor\s+sale\b|\bto\s+buy\b|\bbuy(ing)?\b|\bselling\b/, apply: (u) => (u.dealType = 'sale'), label: () => 'for sale' },
  { re: /\blease\b/, apply: (u) => (u.dealType = 'lease'), label: () => 'lease' },
  { re: /\bfor\s+rent\b|\bto\s+rent\b|\brent(al|ing)?\b/, apply: (u) => (u.dealType ??= 'rent'), label: () => 'for rent' },
  { re: /\bunfurnished\b|\bnot\s+furnished\b|\bempty\b/, apply: (u) => (u.furnished = false), label: () => 'unfurnished' },
  { re: /\bfurnished\b|\bwith\s+furniture\b/, apply: (u) => (u.furnished ??= true), label: () => 'furnished' },
  { re: /\bwater\s+inside\b|\bpipe(\s+water)?\b|\btap\s+water\b|\brunning\s+water\b/, apply: (u) => (u.waterSource = 'pipe'), label: () => 'pipe water' },
  { re: /\bwell(\s+water)?\b/, apply: (u) => (u.waterSource ??= 'well'), label: () => 'well water' },
  { re: /\bhand\s*pump\b|\bpump\b/, apply: (u) => (u.waterSource ??= 'pump'), label: () => 'hand pump' },
  { re: /\blec\b|\bcurrent\b|\belectricity\b|\blight\s+bill\b|\bpower\b/, apply: (u) => (u.power = 'lec'), label: () => 'LEC current' },
  { re: /\bsolar\b/, apply: (u) => (u.power = 'solar'), label: () => 'solar' },
  { re: /\bgenerators?\b|\bgen\b/, apply: (u) => (u.power = 'generator'), label: () => 'generator' },
  { re: /\bfenced?\b|\bgated?\b|\bfence\b|\bcompound\b/, apply: (u) => (u.hasFence = true), label: () => 'fence or gate' },
  { re: /\b(own|private)\s+kitchen\b/, apply: (u) => (u.kitchen = 'private'), label: () => 'private kitchen' },
  { re: /\b(own|private)\s+(bath|bathroom|toilet)\b|\bself[\s-]*contained\b/, apply: (u) => (u.bathroomType = 'private'), label: () => 'own bathroom' },
  { re: /\bshared\s+(bath|bathroom|toilet)\b/, apply: (u) => (u.bathroomType = 'shared'), label: () => 'shared bathroom' },
  { re: /\bverified\b|\bcertified\b|\bchecked\b/, apply: (u) => (u.verifiedOnly = true), label: () => 'verified only' },
];

const STOP = new Set('a an the in at near around by on for with and or of to i me my we need want looking look find show any some is are that which please cheap good nice small big new place places area side close nearby within per month monthly year yearly night nightly week price budget max maximum min minimum less than under below above over more from between up up-to upto about bedroom bedrooms bed beds br room rooms usd us dollars dollar ld lrd l liberian'.split(' '));

/** "$200", "200 usd", "LD 5,000", "5k" → minor units (cents) and currency. */
function readMoney(raw: string): { minor: number; currency?: 'USD' | 'LRD' } | null {
  const m = raw.match(/(us\$|l\$|lrd|ld|usd|\$)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(usd|us|dollars?|lrd|ld|liberian(?:\s+dollars?)?)?/i);
  if (!m) return null;
  let amount = Number(m[2].replace(/,/g, ''));
  if (!Number.isFinite(amount)) return null;
  if (m[3]) amount *= 1000;
  const tag = `${m[1] ?? ''} ${m[4] ?? ''}`.toLowerCase();
  const currency = /l\$|lrd|\bld\b|liberian/.test(tag) ? 'LRD' : /\$|usd|\bus\b|dollar/.test(tag) ? 'USD' : undefined;
  return { minor: Math.round(amount * 100), currency };
}

const MONEY = String.raw`(?:us\$|l\$|lrd\s*|ld\s*|usd\s*|\$)?\s*\d[\d,]*(?:\.\d+)?\s*k?(?:\s*(?:usd|us|dollars?|lrd|ld|liberian(?:\s+dollars?)?))?`;

export function parseQuestion(question: string, places: Place[]): { understood: Understood; labels: string[]; ignored: string[] } {
  const u: Understood = {};
  const labels: string[] = [];
  let text = ` ${question.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim()} `;
  const take = (re: RegExp) => {
    text = text.replace(re, ' ');
  };

  // Price: ranges first, then upper and lower limits, then "around".
  const between = text.match(new RegExp(String.raw`\b(?:between|from)\s+(${MONEY})\s+(?:and|to|-)\s+(${MONEY})`, 'i')) ?? text.match(new RegExp(String.raw`(${MONEY})\s*(?:-|to)\s*(${MONEY})`, 'i'));
  const under = text.match(new RegExp(String.raw`\b(?:under|below|less\s+than|not\s+more\s+than|max(?:imum)?|up\s*to|upto|at\s+most|within|budget(?:\s+of)?|for)\s+(${MONEY})`, 'i'));
  const over = text.match(new RegExp(String.raw`\b(?:over|above|more\s+than|at\s+least|min(?:imum)?|from)\s+(${MONEY})`, 'i'));
  const around = text.match(new RegExp(String.raw`\b(?:around|about|roughly|near)\s+(${MONEY})`, 'i'));
  const priced = (raw: string) => {
    const value = readMoney(raw);
    if (value?.currency) u.currency = value.currency;
    return value;
  };
  if (between && /\d/.test(between[1]) && /\d/.test(between[2]) && /\$|usd|lrd|ld|dollar|between|from/i.test(between[0])) {
    const a = priced(between[1]);
    const b = priced(between[2]);
    if (a && b) {
      u.priceMin = Math.min(a.minor, b.minor);
      u.priceMax = Math.max(a.minor, b.minor);
      take(new RegExp(between[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
  } else {
    if (under) {
      const v = priced(under[1]);
      if (v) u.priceMax = v.minor;
      take(new RegExp(under[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    if (over) {
      const v = priced(over[1]);
      if (v) u.priceMin = v.minor;
      take(new RegExp(over[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    if (!under && !over && around && /\$|usd|lrd|ld|dollar/i.test(around[0])) {
      const v = priced(around[1]);
      if (v) {
        u.priceMin = Math.round(v.minor * 0.8);
        u.priceMax = Math.round(v.minor * 1.2);
      }
      take(new RegExp(around[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    // A bare "$150" with nothing around it reads as the most the reader will pay.
    if (u.priceMax === undefined && u.priceMin === undefined) {
      const bare = text.match(/(us\$|l\$|\$)\s*\d[\d,]*(?:\.\d+)?\s*k?|\b\d[\d,]*(?:\.\d+)?\s*k?\s*(usd|lrd|ld|dollars?)\b/i);
      if (bare) {
        const v = priced(bare[0]);
        if (v) u.priceMax = v.minor;
        take(new RegExp(bare[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      }
    }
  }
  if ((u.priceMin !== undefined || u.priceMax !== undefined) && !u.currency) u.currency = 'USD';
  if (u.priceMin !== undefined || u.priceMax !== undefined) {
    const fmt = (v: number) => (u.currency === 'LRD' ? `L$${(v / 100).toLocaleString('en-US')}` : `US$${(v / 100).toLocaleString('en-US')}`);
    labels.push(u.priceMin !== undefined && u.priceMax !== undefined ? `${fmt(u.priceMin)}–${fmt(u.priceMax)}` : u.priceMax !== undefined ? `under ${fmt(u.priceMax)}` : `over ${fmt(u.priceMin!)}`);
  }

  // Bedrooms: "2 bedroom", "two-bedroom", "2br", "3 bed".
  const beds = text.match(/\b(\d|one|two|three|four|five|six)\s*-?\s*(bed(room)?s?|br|bd)\b/);
  if (beds) {
    u.bedrooms = /\d/.test(beds[1]) ? Number(beds[1]) : NUMBER_WORDS[beds[1]];
    labels.push(`${u.bedrooms} bedroom${u.bedrooms > 1 ? 's' : ''}+`);
    take(new RegExp(beds[0]));
  }

  // Features before the category, so "self-contained" also sets the bathroom.
  for (const rule of RULES) {
    if (rule.re.test(text)) {
      rule.apply(u);
      labels.push(rule.label(u));
      if (!/self[\s-]*contained/.test(rule.re.source)) take(new RegExp(rule.re.source, 'g'));
    }
  }

  for (const [re, key] of CATEGORY_WORDS) {
    if (re.test(text)) {
      u.category = key;
      take(new RegExp(re.source, 'g'));
      break;
    }
  }
  if (!u.category && u.bedrooms) u.category = 'apartment,whole_house';
  if (u.category === 'land' && !u.dealType) u.dealType = 'sale';
  if (u.dealType && labels.filter((label) => label === 'for rent').length && u.dealType !== 'rent') labels.splice(labels.indexOf('for rent'), 1);

  // Place: the longest community or district name (or alias) the words contain.
  const folded = foldName(text);
  let best: { place: Place; length: number } | null = null;
  for (const place of places) {
    for (const label of [place.name, ...place.aliases]) {
      const key = foldName(label);
      if (key.length >= 4 && folded.includes(key) && (!best || key.length > best.length || (key.length === best.length && place.kind === 'community' && best.place.kind === 'district'))) best = { place, length: key.length };
    }
  }
  if (best) {
    if (best.place.kind === 'community') u.communityId = best.place.id;
    else u.districtId = best.place.id;
    u.place = best.place.name;
    labels.push(best.place.name);
    for (const label of [best.place.name, ...best.place.aliases]) {
      const words = label.toLowerCase().split(/[\s-]+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      if (words.length) take(new RegExp(String.raw`\b${words.join(String.raw`[\s-]*`)}\b`, 'g'));
    }
  }

  const ignored = text
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !STOP.has(word) && !/^\d+$/.test(word) && word.length > 1)
    .filter((word, index, all) => all.indexOf(word) === index);
  return { understood: u, labels, ignored };
}

/** The search address for the understood filters (the web's /search parameters). */
export function searchParamsFor(u: Understood): Record<string, string> {
  const out: Record<string, string> = {};
  if (u.category) out.category = u.category;
  if (u.bedrooms) out.bedrooms = String(u.bedrooms);
  if (u.priceMin !== undefined) out.priceMin = String(u.priceMin / 100);
  if (u.priceMax !== undefined) out.priceMax = String(u.priceMax / 100);
  if (u.currency) out.currency = u.currency;
  for (const key of ['dealType', 'waterSource', 'power', 'kitchen', 'bathroomType', 'communityId', 'districtId'] as const) if (u[key]) out[key] = String(u[key]);
  for (const key of ['furnished', 'hasFence', 'verifiedOnly'] as const) if (u[key] !== undefined) out[key] = String(u[key]);
  return out;
}
