import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenDateMismatch } from '../src/agents/infra.js';

const META = new Date('2026-12-25T16:18:46Z');

test('admin-fallet: 9 december i Admiral, 25 december hos Meta → avvikelse', () => {
  const m = tokenDateMismatch('2026-12-09T13:06:24.973', META, true);
  assert.ok(m);
  assert.equal(m.db.toISOString(), '2026-12-09T13:06:24.973Z');
});

test('skillnad under ett dygn räknas inte', () => {
  assert.equal(tokenDateMismatch('2026-12-25 10:00:00', META, true), null);
});

test('ogiltigt token, saknat datum eller token utan utgång jämförs inte', () => {
  assert.equal(tokenDateMismatch('2026-12-09T13:06:24', META, false), null);
  assert.equal(tokenDateMismatch(null, META, true), null);
  assert.equal(tokenDateMismatch('2026-12-09T13:06:24', null, true), null);
});
