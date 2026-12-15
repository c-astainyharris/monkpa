import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, fallbackShell, idFromSlug, injectPage, listingMeta, listingPath, missingMeta, previewImageUrl, priceText, slugify } from './page.js';

const ID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const SHELL =
  '<!doctype html><html lang="en"><head><meta charset="UTF-8"/><meta name="description" content="Find your room."/><title>MonKpa — Find your room</title></head><body><div id="root"></div><script type="module" src="/assets/index.js"></script></body></html>';

test('slugs are lower-case ASCII words joined by dashes', () => {
  assert.equal(slugify('Sinkor / Old Road'), 'sinkor-old-road');
  assert.equal(slugify("Lou's  Room & Bath — Côte"), 'lous-room-and-bath-cote');
  assert.equal(slugify('   '), '');
  const long = slugify('Spacious single room with private bathroom near the main road in Red Light market', 40);
  assert.ok(long.length <= 40 && !long.endsWith('-'), long);
});

test('the path is /l/{county}/{community}/{slug}-{id}, with fallbacks', () => {
  assert.equal(
    listingPath({ id: ID, title: 'Single room, call 0777123456', county: 'Montserrado', district: 'Paynesville', community: 'Red Light' }),
    `/l/montserrado/red-light/single-room-call-${ID}`,
  );
  assert.equal(listingPath({ id: ID.toUpperCase(), title: '!!!', county: 'Bong', district: 'Gbarnga' }), `/l/bong/gbarnga/listing-${ID}`);
  assert.equal(listingPath({ id: ID, title: 'Shop', county: null }), `/l/liberia/all/shop-${ID}`);
});

test('the ID is read from the end of the last part', () => {
  assert.equal(idFromSlug(`room-near-jfk-${ID}`), ID);
  assert.equal(idFromSlug(ID.toUpperCase()), ID);
  assert.equal(idFromSlug('room-near-jfk'), null);
  assert.equal(idFromSlug(undefined), null);
});

test('prices read as in the app', () => {
  assert.equal(priceText(450000n, 'LRD', 'per_month'), 'L$4,500/month');
  assert.equal(priceText(2550, 'USD', 'per_night'), '$25.50/night');
  assert.equal(priceText(12_000_000, 'USD', 'one_time'), '$120,000');
});

test('text for previews has no phone numbers or links and is cut at a word', () => {
  assert.equal(cleanText('Call +231 77 514 8820 or www.x.com now', 100), 'Call or now');
  const cut = cleanText('word '.repeat(50), 30);
  assert.ok(cut.length <= 30 && cut.endsWith('…'), cut);
});

test('preview photos are 1200 × 630 JPEG on Cloudinary; other URLs as they are; relative ones dropped', () => {
  assert.equal(
    previewImageUrl('https://res.cloudinary.com/demo/image/upload/v1/listings/a.jpg'),
    'https://res.cloudinary.com/demo/image/upload/f_jpg,q_auto:good,c_fill,g_auto,w_1200,h_630/v1/listings/a.jpg',
  );
  assert.equal(previewImageUrl('http://localhost:8000/media/a.webp'), 'http://localhost:8000/media/a.webp');
  assert.equal(previewImageUrl('/media/a.webp'), null);
  assert.equal(previewImageUrl(null), null);
});

const listing = {
  id: ID,
  title: 'Spacious single room <near> "JFK"',
  description: 'Quiet yard, pipe water. Call 0777123456 to see it.',
  county: 'Montserrado',
  district: 'Greater Monrovia',
  community: 'Sinkor',
  priceAmountMinor: 450000n,
  currency: 'LRD',
  pricePeriod: 'per_month',
  badge: 'verified',
  categoryName: 'Empty single room',
  photoUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg',
};

test('a live listing gets title, price, community, badge and photo tags', () => {
  const meta = listingMeta(listing, 'https://monkpa.com/');
  assert.equal(meta.status, 200);
  assert.equal(meta.title, 'Spacious single room <near> "JFK" · L$4,500/month in Sinkor | MonKpa');
  assert.match(meta.description, /^L\$4,500\/month · Sinkor, Montserrado · Verified ✓\. Quiet yard, pipe water\. Call to see it\.$/);
  assert.equal(meta.canonicalUrl, `https://monkpa.com/l/montserrado/sinkor/spacious-single-room-near-jfk-${ID}`);
  assert.match(meta.imageUrl ?? '', /w_1200,h_630/);
  assert.ok(meta.index);

  const html = injectPage(SHELL, meta);
  assert.equal((html.match(/<title>/g) ?? []).length, 1, 'one title');
  assert.equal((html.match(/name="description"/g) ?? []).length, 1, 'one description');
  assert.match(html, /<meta property="og:title" content="Spacious single room &lt;near&gt; &quot;JFK&quot; · L\$4,500\/month in Sinkor"\/>/);
  assert.match(html, /<meta property="og:image" content="https:\/\/res\.cloudinary\.com\/[^"]+w_1200,h_630[^"]+"\/>/);
  assert.match(html, /<meta property="og:image:width" content="1200"\/>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/monkpa\.com\/l\/montserrado\/sinkor\//);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image"\/>/);
  assert.match(html, /<div id="root"><\/div>/, 'the app still mounts');
  assert.match(html, /<noscript><main><h1>Spacious single room &lt;near&gt;/);
  assert.ok(!html.includes('0777123456') && !html.includes('<near>'), 'no phone number, no raw markup');
});

test('no badge without a verification; a hidden listing is not indexed', () => {
  const meta = listingMeta({ ...listing, badge: null, photoUrl: null }, 'https://monkpa.com', { index: false, note: 'May no longer be available' });
  assert.ok(!meta.description.includes('Verified'));
  assert.ok(meta.description.startsWith('May no longer be available. L$4,500'));
  const html = injectPage(SHELL, meta);
  assert.match(html, /<meta name="robots" content="noindex"\/>/);
  // No photo: the brand card stands in.
  assert.equal(meta.imageUrl, 'https://monkpa.com/brand/monkpa-share.png');
  assert.match(html, /og:image:width" content="1200"/);
});

test('a missing listing gets a 404 page that is not indexed', () => {
  const html = injectPage(SHELL, missingMeta());
  assert.equal(missingMeta().status, 404);
  assert.match(html, /<title>Listing not available \| MonKpa<\/title>/);
  assert.match(html, /noindex/);
  assert.ok(!html.includes('og:url'));
});

test('the fallback page sends people to the app safely', () => {
  const html = fallbackShell('https://monkpa.com/listing/x"</script><script>alert(1)</script>');
  assert.ok(!html.includes('</script><script>alert'));
  assert.match(html, /<div id="root">/);
});
