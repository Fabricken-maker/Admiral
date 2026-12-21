import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncTokenExpiry, toDbTimestamp, TOLERANCE_MS } from '../netlify/functions/lib/token-expiry.js';

// Låtsas-Supabase som loggar uppdateringar av meta_tokens.
function fakeSupabase({ error = null } = {}) {
  const updates = [];
  return {
    updates,
    from(table) {
      return {
        update(values) {
          return { eq: async (col, val) => { updates.push({ table, values, where: { [col]: val } }); return { error }; } };
        },
      };
    },
  };
}
const meta = (data) => async (url) => {
  assert.match(url, /\/debug_token\?input_token=tok&access_token=1%7Csecret$/);
  return { json: async () => ({ data }) };
};
const args = (extra) => ({ userId: 3, accessToken: 'tok', appId: '1', appSecret: 'secret', ...extra });
const META_EXP = Date.parse('2026-12-25T16:18:46Z') / 1000;

test('inaktuellt datum i databasen rättas till Metas (admin-fallet: 9 dec i databasen, 25 dec hos Meta)', async () => {
  const supabase = fakeSupabase();
  const r = await syncTokenExpiry({ supabase, ...args({ expiresAt: '2026-12-09T13:06:24.973', fetchImpl: meta({ is_valid: true, expires_at: META_EXP }) }) });
  assert.deepEqual(r, { valid: true, changed: true, before: '2026-12-09T13:06:24.973', expiresAt: '2026-12-25T16:18:46.000' });
  assert.deepEqual(supabase.updates, [{ table: 'meta_tokens', values: { expires_at: '2026-12-25T16:18:46.000' }, where: { user_id: 3 } }]);
});

test('samma datum (inom en timme) lämnas orört', async () => {
  const supabase = fakeSupabase();
  const r = await syncTokenExpiry({ supabase, ...args({ expiresAt: '2026-12-25 16:30:00', fetchImpl: meta({ is_valid: true, expires_at: META_EXP }) }) });
  assert.equal(r.changed, false);
  assert.equal(supabase.updates.length, 0);
  assert.equal(TOLERANCE_MS, 3600_000);
});

test('saknat datum i databasen fylls i', async () => {
  const supabase = fakeSupabase();
  const r = await syncTokenExpiry({ supabase, ...args({ expiresAt: null, fetchImpl: meta({ is_valid: true, expires_at: META_EXP }) }) });
  assert.equal(r.changed, true);
  assert.equal(r.before, null);
});

test('ogiltigt token och token som aldrig går ut lämnas orörda', async () => {
  for (const data of [{ is_valid: false, expires_at: 0 }, { is_valid: true, expires_at: 0 }]) {
    const supabase = fakeSupabase();
    const r = await syncTokenExpiry({ supabase, ...args({ expiresAt: '2026-12-09T13:06:24', fetchImpl: meta(data) }) });
    assert.equal(r.changed, false);
    assert.equal(r.valid, data.is_valid);
    assert.equal(supabase.updates.length, 0);
  }
});

test('fel från Meta eller databasen kastas', async () => {
  const failing = async () => ({ json: async () => ({ error: { message: 'Invalid OAuth access token' } }) });
  await assert.rejects(syncTokenExpiry({ supabase: fakeSupabase(), ...args({ expiresAt: null, fetchImpl: failing }) }), /Meta: Invalid OAuth/);
  await assert.rejects(syncTokenExpiry({ supabase: fakeSupabase({ error: { message: 'nekad' } }), ...args({ expiresAt: null, fetchImpl: meta({ is_valid: true, expires_at: META_EXP }) }) }), /meta_tokens: nekad/);
});

test('datumet sparas i UTC utan tidszon, som kolumnen kräver', () => {
  assert.equal(toDbTimestamp(new Date('2026-12-25T16:18:46Z')), '2026-12-25T16:18:46.000');
});
