import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePropertyIds, reportBodies, toDaily, mergeDaily, runReports } from '../netlify/functions/lib/ga4.js';

const rows = (pairs) => ({ rows: pairs.map(([date, n]) => ({ dimensionValues: [{ value: date }], metricValues: [{ value: String(n) }] })) });

test('en eller flera egendomar, kommaseparerade', () => {
  assert.deepEqual(parsePropertyIds('538321992'), ['538321992']);
  assert.deepEqual(parsePropertyIds(' 538321992 , 111222333,,538321992 '), ['538321992', '111222333']);
  assert.deepEqual(parsePropertyIds(undefined), []);
});

test('frågorna är oförändrade: Meta/cpc-sessioner och boka-klick från Meta', () => {
  const b = reportBodies(7, 'boka_click');
  assert.deepEqual(b.sessions.dateRanges, [{ startDate: '7daysAgo', endDate: 'today' }]);
  assert.deepEqual(b.sessions.dimensionFilter.orGroup.expressions.map((e) => [e.filter.fieldName, e.filter.stringFilter.value]),
    [['sessionSource', 'facebook'], ['sessionSource', 'instagram'], ['sessionMedium', 'cpc']]);
  const [event, social] = b.boka.dimensionFilter.andGroup.expressions;
  assert.equal(event.filter.stringFilter.value, 'boka_click');
  assert.deepEqual(social.orGroup.expressions.map((e) => e.filter.stringFilter.value), ['facebook', 'instagram']);
});

test('dagsrader slås ihop per datum', () => {
  assert.deepEqual(toDaily(rows([['20261102', 3], ['20261101', 2]]), rows([['20261102', 1]])), [
    { date: '2026-11-01', sessions: 2, boka_clicks: 0 },
    { date: '2026-11-02', sessions: 3, boka_clicks: 1 },
  ]);
});

test('felsvar från GA4 blir ett fel, inte tom data', () => {
  assert.throws(() => toDaily({ error: { code: 403, message: 'User does not have sufficient permissions for this property.' } }, {}), /sufficient permissions/);
});

test('två egendomar summeras per dag', () => {
  const merged = mergeDaily([
    [{ date: '2026-11-01', sessions: 2, boka_clicks: 0 }],
    [{ date: '2026-11-01', sessions: 40, boka_clicks: 3 }, { date: '2026-11-02', sessions: 55, boka_clicks: 4 }],
  ]);
  assert.deepEqual(merged, [
    { date: '2026-11-01', sessions: 42, boka_clicks: 3 },
    { date: '2026-11-02', sessions: 55, boka_clicks: 4 },
  ]);
});

test('egendom utan åtkomst rapporteras separat; övriga egendomar räknas ändå', async () => {
  const fake = async (url, { body }) => {
    const isBoka = JSON.parse(body).dimensionFilter.andGroup;
    if (url.includes('/properties/999:')) return { json: async () => ({ error: { message: 'User does not have sufficient permissions for this property.' } }) };
    return { json: async () => (isBoka ? rows([['20261102', 4]]) : rows([['20261102', 55]])) };
  };
  const r = await runReports(['111', '999'], 'tok', 7, 'boka_click', fake);
  assert.deepEqual(r.daily, [{ date: '2026-11-02', sessions: 55, boka_clicks: 4 }]);
  assert.deepEqual(r.errors, [{ property: '999', error: 'User does not have sufficient permissions for this property.' }]);
  assert.deepEqual(r.properties, [
    { id: '111', sessions: 55, boka_clicks: 4 },
    { id: '999', sessions: 0, boka_clicks: 0, error: 'User does not have sufficient permissions for this property.' },
  ]);
});
