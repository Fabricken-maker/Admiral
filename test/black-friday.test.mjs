import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BF, BF_ADS, BF_TOTALS, BF_OUTSIDE, buildSummary, isBfSale } from '../netlify/functions/lib/black-friday.js';

const sum = (key) => Math.round(BF_ADS.reduce((s, a) => s + a[key], 0) * 100) / 100;

test('de frysta annonssiffrorna summerar till totalen', () => {
  assert.equal(BF_ADS.length, 6);
  for (const key of ['spend', 'impressions', 'link_clicks', 'clicks', 'landing_views']) {
    assert.equal(sum(key), BF_TOTALS[key], key);
  }
  // Räckvidd är unika personer och går inte att summera per annons.
  assert.ok(BF_TOTALS.reach <= sum('reach'));
});

test('sammanfattning: kostnad under, före och efter erbjudandet', () => {
  const v = buildSummary([]);
  assert.equal(v.status, 'ended');
  assert.deepEqual(v.period, { from: '2026-11-25', to: '2026-11-27' });
  assert.equal(v.spend.during, 1481.92);
  assert.equal(v.spend.before, BF_OUTSIDE.before.spend);
  assert.equal(v.spend.after, BF_OUTSIDE.after.spend);
  assert.equal(v.spend.all, 3643.82);
  assert.equal(v.spend.over_budget, 1643.82);
  assert.equal(v.budget, BF.totalBudget);
  assert.ok(Math.abs(v.totals.cpc - 1481.92 / 294) < 1e-9);
  assert.equal(v.ads.find((a) => a.name === 'TB_BF_Ganget').cpc, null);
});

test('sålda kort: bara rader märkta Black Friday, kostnad per kort på all annonskostnad', () => {
  assert.ok(isBfSale({ notes: 'Black Friday 2026, klippkort i MATCHi' }));
  assert.ok(isBfSale({ notes: 'BF-kort' }));
  assert.ok(!isBfSale({ notes: 'Prova50' }));
  assert.ok(!isBfSale({ notes: null }));
  const v = buildSummary([
    { conversion_date: '2026-11-24', courses_sold: 1, revenue_sek: '1500', notes: 'Black Friday 2026, MATCHi' },
    { conversion_date: '2026-11-28', courses_sold: 1, revenue_sek: '1500', notes: 'Black Friday 2026, klippkort' },
    { conversion_date: '2026-11-26', courses_sold: 4, revenue_sek: '2000', notes: 'Prova50' },
    { conversion_date: '2026-11-26', courses_sold: 1, revenue_sek: '800', notes: null },
  ]);
  assert.equal(v.sales.cards, 2);
  assert.equal(v.sales.revenue, 3000);
  assert.equal(v.sales.cost_per_card, 3643.82 / 2);
  assert.ok(Math.abs(v.sales.roas - 3000 / 3643.82) < 1e-9);
  const none = buildSummary([]);
  assert.equal(none.sales.cards, 0);
  assert.equal(none.sales.cost_per_card, null);
  assert.equal(none.sales.roas, null);
});

test('black-friday anropar inte Meta och tillåter bara GET', () => {
  for (const f of ['netlify/functions/black-friday.js', 'netlify/functions/lib/black-friday.js']) {
    const s = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.ok(!/graphPost|graphGet|meta-graph|method:\s*'POST'/.test(s), f);
  }
  const s = fs.readFileSync(new URL('../netlify/functions/black-friday.js', import.meta.url), 'utf8');
  assert.match(s, /httpMethod !== 'GET'/);
  assert.match(s, /userId !== BF\.userId/);
});

test('fliken och den gamla sidan är borta, sammanfattningen ligger i dashboarden', () => {
  const dash = fs.readFileSync(new URL('../public/dashboard.html', import.meta.url), 'utf8');
  assert.ok(!dash.includes('nav-bf'));
  assert.ok(!dash.includes('black-friday.html'));
  assert.ok(dash.includes('id="ended-panel"'));
  assert.ok(!fs.existsSync(new URL('../public/black-friday.html', import.meta.url)));
});
