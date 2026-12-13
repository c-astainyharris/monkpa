import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestion, searchParamsFor, type Place } from './parser.js';

const places: Place[] = [
  { id: 'c-sinkor', name: 'Sinkor', aliases: [], kind: 'community' },
  { id: 'c-redlight', name: 'Red Light', aliases: ['Redlight'], kind: 'community' },
  { id: 'c-elwa', name: 'ELWA Junction', aliases: ['ELWA'], kind: 'community' },
  { id: 'c-oldroad', name: 'Old Road', aliases: [], kind: 'community' },
  { id: 'd-paynes', name: 'Paynesville', aliases: [], kind: 'district' },
  { id: 'c-congotown', name: 'Congo Town', aliases: ['Congotown'], kind: 'community' },
];
const ask = (q: string) => parseQuestion(q, places);

// Sample questions with what must be understood (the spec asks for testing on sample questions).
const SAMPLES: Array<[string, Record<string, unknown>]> = [
  ['2 bedroom in Sinkor under $200', { bedrooms: 2, communityId: 'c-sinkor', priceMax: 20000, currency: 'USD', category: 'apartment,whole_house' }],
  ['room in redlight', { category: 'empty_single_room', communityId: 'c-redlight' }],
  ['Room in Red-Light less than 5000 LD', { category: 'empty_single_room', communityId: 'c-redlight', priceMax: 500000, currency: 'LRD' }],
  ['self contained room near ELWA with water inside', { category: 'empty_single_room', bathroomType: 'private', waterSource: 'pipe', communityId: 'c-elwa' }],
  ['apartment in Paynesville between $150 and $300', { category: 'apartment', districtId: 'd-paynes', priceMin: 15000, priceMax: 30000 }],
  ['three bedroom house for sale in Congo Town', { bedrooms: 3, category: 'whole_house', dealType: 'sale', communityId: 'c-congotown' }],
  ['cheap shop on Old Road', { category: 'shop', communityId: 'c-oldroad' }],
  ['guest house in sinkor around $40', { category: 'guest_house', communityId: 'c-sinkor', priceMin: 3200, priceMax: 4800 }],
  ['hotel with generator and current', { category: 'hotel', power: 'generator' }],
  ['furnished apartment with fence', { category: 'apartment', furnished: true, hasFence: true }],
  ['unfurnished 2br flat', { category: 'apartment', bedrooms: 2, furnished: false }],
  ['office space for lease in Sinkor', { category: 'office', dealType: 'lease', communityId: 'c-sinkor' }],
  ['land for sale in Paynesville', { category: 'land', dealType: 'sale', districtId: 'd-paynes' }],
  ['verified room under 50 usd', { category: 'empty_single_room', verifiedOnly: true, priceMax: 5000 }],
  ['single room with solar', { category: 'empty_single_room', power: 'solar' }],
  ['room with own kitchen and shared bathroom', { category: 'empty_single_room', kitchen: 'private', bathroomType: 'shared' }],
  ['cook shop near Red Light', { category: 'cook_shop', communityId: 'c-redlight' }],
  ['restaurant in Sinkor', { category: 'restaurant', communityId: 'c-sinkor' }],
  ['house to rent over $500', { category: 'whole_house', dealType: 'rent', priceMin: 50000 }],
  ['room for $30', { category: 'empty_single_room', priceMax: 3000 }],
  ['Room for L$ 3,500 in Old Road', { category: 'empty_single_room', priceMax: 350000, currency: 'LRD', communityId: 'c-oldroad' }],
  ['2 bed apartment with well water in Congotown', { bedrooms: 2, category: 'apartment', waterSource: 'well', communityId: 'c-congotown' }],
  ['room with hand pump', { category: 'empty_single_room', waterSource: 'pump' }],
  ['house up to 1.5k usd', { category: 'whole_house', priceMax: 150000 }],
];

test('sample questions', () => {
  for (const [question, want] of SAMPLES) {
    const { understood } = ask(question);
    for (const [key, value] of Object.entries(want)) assert.deepEqual((understood as Record<string, unknown>)[key], value, `${question} → ${key}`);
  }
});

test('words it does not understand are listed, not guessed', () => {
  const { ignored, understood } = ask('room in Sinkor near the blue church');
  assert.equal(understood.communityId, 'c-sinkor');
  assert.ok(ignored.includes('blue') && ignored.includes('church'), ignored.join(','));
});

test('nothing understood gives no filters', () => {
  const { understood, labels } = ask('hello there');
  assert.deepEqual(understood, {});
  assert.deepEqual(labels, []);
});

test('search parameters use whole units', () => {
  assert.deepEqual(searchParamsFor(ask('2 bedroom in Sinkor under $200').understood), { category: 'apartment,whole_house', bedrooms: '2', priceMax: '200', currency: 'USD', communityId: 'c-sinkor' });
});
