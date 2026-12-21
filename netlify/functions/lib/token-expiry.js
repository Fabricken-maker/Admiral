/**
 * Utgångsdatumet för Meta-kopplingen hämtas från Meta.
 *
 * meta_tokens.expires_at sätts när kunden kopplar Meta. Meta förlänger sedan långlivade token
 * som används, så datumet i databasen blir inaktuellt och Admiral spärrar ett token som
 * fortfarande gäller (admin-kopplingen stod som utgången 9 december när Meta angav 25 december).
 * Den här modulen läser tokenets status från Meta (debug_token, bara läsning) och rättar datumet.
 */
import { toDate } from './token-notice.js';

const GRAPH = 'https://graph.facebook.com/v25.0';
export const TOLERANCE_MS = 3600_000; // mindre skillnader än en timme rättas inte

export async function debugToken(token, { appId, appSecret, fetchImpl = fetch }) {
  const url = `${GRAPH}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(`${appId}|${appSecret}`)}`;
  const json = await (await fetchImpl(url)).json();
  if (json.error) throw new Error(`Meta: ${json.error.message}`);
  return json.data || {};
}

// meta_tokens.expires_at är "timestamp without time zone" i UTC: spara utan tidszon.
export const toDbTimestamp = (date) => date.toISOString().replace('Z', '');

/**
 * Jämför databasens utgångsdatum med Metas och rättar det vid avvikelse.
 * Returnerar { valid, changed, expiresAt, before }. Ett token som Meta säger aldrig går ut
 * (expires_at 0) eller som är ogiltigt lämnas orört.
 */
export async function syncTokenExpiry({ supabase, userId, accessToken, expiresAt, appId, appSecret, fetchImpl }) {
  const d = await debugToken(accessToken, { appId, appSecret, fetchImpl });
  if (!d.is_valid) return { valid: false, changed: false, expiresAt };
  if (!d.expires_at) return { valid: true, changed: false, expiresAt };

  const fromMeta = new Date(d.expires_at * 1000);
  const current = expiresAt ? toDate(expiresAt) : null;
  if (current && Math.abs(fromMeta.getTime() - current.getTime()) <= TOLERANCE_MS) {
    return { valid: true, changed: false, expiresAt };
  }

  const value = toDbTimestamp(fromMeta);
  const { error } = await supabase.from('meta_tokens').update({ expires_at: value }).eq('user_id', userId);
  if (error) throw new Error(`meta_tokens: ${error.message}`);
  return { valid: true, changed: true, before: expiresAt ?? null, expiresAt: value };
}
