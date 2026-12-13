import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY_FIELDS } from '../listings/fields.js';
import { readyToEnable, windowsProblem } from './categories.js';

test('freshness days run confirm < hide < expire, whole days, at most two years', () => {
  assert.equal(windowsProblem({ confirmDays: 14, hideDays: 21, expireDays: 45 }), null);
  assert.match(windowsProblem({ confirmDays: 21, hideDays: 21, expireDays: 45 }) ?? '', /hide days must be more than confirm days/);
  assert.match(windowsProblem({ confirmDays: 14, hideDays: 45, expireDays: 45 }) ?? '', /expire days must be more than hide days/);
  assert.match(windowsProblem({ confirmDays: 0, hideDays: 21, expireDays: 45 }) ?? '', /1 or more/);
  assert.match(windowsProblem({ confirmDays: 14, hideDays: 21, expireDays: 800 }) ?? '', /at most 730/);
});

test('a category with no form fields is not ready to switch on (spec: "when its fields ... are ready")', () => {
  assert.ok(readyToEnable(CATEGORY_FIELDS.land.fields), 'land has its fields');
  assert.ok(!readyToEnable(CATEGORY_FIELDS.school.fields), 'schools have none yet');
  assert.ok(!readyToEnable(null));
});
