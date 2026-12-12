import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPinInCounty, countyAt } from './geo.js';
import { cleanAliases, foldName, matchPlace } from './names.js';
import { publicPin } from './service.js';

// Reference points; approximate town-centre coordinates.
const TOWNS: [string, number, number, string][] = [
  ['Red Light', 6.2853, -10.7058, 'Montserrado'],
  ['Kakata', 6.53, -10.3517, 'Margibi'],
  ['Gbarnga', 6.9956, -9.4722, 'Bong'],
  ['Harper', 4.375, -7.7169, 'Maryland'],
  ['Zwedru', 6.0667, -8.1281, 'Grand Gedeh'],
  ['Voinjama', 8.4219, -9.7478, 'Lofa'],
  ['Sanniquellie', 7.3622, -8.7061, 'Nimba'],
];

test('towns fall in their county', () => {
  for (const [town, lat, lng, county] of TOWNS) {
    assert.equal(countyAt(lat, lng), county, town);
    assert.deepEqual(checkPinInCounty(county, lat, lng), { ok: true, exact: true }, town);
  }
});

test('REQ-LOC-001: a pin in another county is refused and names that county', () => {
  const result = checkPinInCounty('Montserrado', 6.9956, -9.4722); // Gbarnga
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.foundIn, 'Bong');
});

test('pins outside Liberia or far out to sea are refused', () => {
  assert.equal(checkPinInCounty('Montserrado', 51.5, -0.12).ok, false); // London
  assert.equal(checkPinInCounty('Montserrado', 5.0, -11.5).ok, false); // Atlantic
  assert.equal(checkPinInCounty('Montserrado', Number.NaN, -10.7).ok, false);
});

test('coastal pins just off the simplified coastline are accepted', () => {
  // Mamba Point and ELWA sit on the coast; the 1:10m outline puts them about 0.7–1.2 km offshore.
  assert.deepEqual(checkPinInCounty('Montserrado', 6.3195, -10.8108), { ok: true, exact: false });
  assert.deepEqual(checkPinInCounty('Montserrado', 6.2367, -10.7006), { ok: true, exact: false });
});

test('names fold spaces, hyphens, case and accents', () => {
  assert.equal(foldName('Red-Light'), foldName('redlight'));
  assert.equal(foldName(' Gbi & Doru '), 'gbianddoru');
  assert.equal(foldName('Pléebo'), 'pleebo');
});

test('REQ-LOC-001: "Redlight" matches Red Light through its alias', () => {
  const match = matchPlace('Redlight', 'Red Light', ['Redlight', 'Red-Light', 'Paynesville']);
  assert.equal(match.score, 3);
  assert.equal(match.via, 'alias');
  assert.equal(match.alias, 'Redlight');
});

test('match ranking: exact name, then alias, then partial', () => {
  assert.equal(matchPlace('Red Light', 'Red Light', ['Redlight']).via, 'name');
  assert.equal(matchPlace('ELWA', 'King Gray-ELWA', ['ELWA']).score, 3);
  assert.equal(matchPlace('Duport', 'Duport Road South', ['Duport Road']).score, 1);
  assert.equal(matchPlace('x', 'Red Light', []).score, 0);
});

test('alias clean-up keeps local spellings, drops duplicates and the name', () => {
  assert.deepEqual(cleanAliases('Red Light', ['Redlight', 'Red-Light', 'red light', ' Redlight ', '', 'Red  Light Market']), [
    'Redlight',
    'Red-Light',
    'Red Light Market',
  ]);
});

test('public pins: rooms snap to a ~220 m grid, hotels stay exact', () => {
  const room = publicPin('empty_single_room', 6.2853, -10.7058);
  assert.equal(room.approximate, true);
  assert.ok(Math.abs((room.lat ?? 0) - 6.2853) <= 0.002 && Math.abs((room.lng ?? 0) + 10.7058) <= 0.002);
  assert.deepEqual(publicPin('empty_single_room', 6.28531, -10.70581), room, 'same cell for nearby points');
  assert.deepEqual(publicPin('hotel', 6.2853, -10.7058), { lat: 6.2853, lng: -10.7058, approximate: false });
});

test('community names typed by listers are tidied or refused', async () => {
  const { tidyName } = await import('./routes.js');
  assert.equal(tidyName('  new   hope village. '), 'New Hope Village');
  assert.equal(tidyName('RED LIGHT'), 'Red Light');
  assert.equal(tidyName("Jartu's Town"), "Jartu's Town");
  assert.equal(tidyName('call 0886 123 456'), null);
  assert.equal(tidyName('www.example.com'), null);
  assert.equal(tidyName('x'), null);
  assert.equal(tidyName('<script>'), null);
});
