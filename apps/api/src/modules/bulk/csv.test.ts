import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, rowToBody, templateHeader, type Gazetteer } from './csv.js';
import type { CategoryField } from '../listings/fields.js';

test('csv parsing', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n\n1,2'), [['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,"line\nbreak"'), [['a', 'line\nbreak']]);
});

const fields: CategoryField[] = [
  { key: 'level', label: 'Level', type: 'select', required: true, filterable: true, options: [{ value: 'primary', label: 'Primary' }, { value: 'secondary', label: 'Secondary' }] },
  { key: 'boarding', label: 'Boarding', type: 'boolean', required: false, filterable: false },
  { key: 'classrooms', label: 'Classrooms', type: 'integer', required: false, filterable: false },
];
const gaz: Gazetteer = {
  counties: [{ id: 'mo', name: 'Montserrado' }],
  districts: [{ id: 'gm', name: 'Greater Monrovia', countyId: 'mo' }],
  communities: [{ id: 'sk', name: 'Sinkor', aliases: [], districtId: 'gm', lat: 6.29, lng: -10.77 }],
};

test('template header', () => {
  assert.deepEqual(templateHeader(fields).slice(-3), ['level', 'boarding', 'classrooms']);
});

test('a good row becomes a draft body', () => {
  const r = rowToBody('school', fields, { title: 'Sinkor Community Primary School', description: 'Government primary school with six classrooms and a playground.', price: '0.01', currency: 'usd', price_period: 'year', county: 'montserrado', district: '', community: 'SINKOR', lat: '', lng: '', level: 'Primary', boarding: 'no', classrooms: '6' }, gaz);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.body.communityId, 'sk');
    assert.equal(r.body.lat, 6.29, 'community centre used when no pin');
    assert.equal(r.body.pricePeriod, 'per_year');
    assert.deepEqual(r.body.details, { level: 'primary', boarding: false, classrooms: 6 });
  }
});

test('a bad row lists every problem', () => {
  const r = rowToBody('school', fields, { title: 'Short', description: 'x', price: 'free', currency: 'EUR', county: 'Bong', level: 'college' }, gaz);
  assert.ok(!r.ok);
  if (!r.ok) assert.deepEqual(r.errors.map((e) => e.field).sort(), ['county', 'currency', 'description', 'lat', 'level', 'price', 'title']);
});
