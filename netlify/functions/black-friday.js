/**
 * Admiral — Black Friday 2026 (DB Golf / TeeBox), avslutad kampanj
 * GET /api/black-friday → sammanfattning: frysta slutsiffror från Meta + sålda kort ur manual_conversions.
 *
 * Åtkomst: admin och DB Golf (user 6). Anropar inte Meta.
 */
import jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';
import { getCorsHeaders } from './lib/cors.js';
import { modern } from './lib/modern.js';
import { BF, buildSummary } from './lib/black-friday.js';

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const ADMIN_EMAIL = process.env.ADMIRAL_ADMIN_EMAIL || 'admin@admiralai.se';

// Köp i MATCHi, inlagda som manuella konverteringar på DB Golfs budgetplaner för BF-kampanjerna.
async function bfSales() {
  const { data, error } = await supabase
    .from('manual_conversions')
    .select('conversion_date, courses_sold, revenue_sek, notes, budget_plans!inner(campaign_name, user_id)')
    .eq('budget_plans.user_id', BF.userId)
    .in('budget_plans.campaign_name', Object.values(BF.campaignNames))
    .gte('conversion_date', BF.salesSince);
  if (error) throw new Error(`Kunde inte läsa köpen: ${error.message}`);
  return data || [];
}

const handler = async (event) => {
  const cors = getCorsHeaders(event, 'GET, OPTIONS');
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  const json = (statusCode, body) => ({ statusCode, headers: { ...cors, 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });

  const auth = (event.headers.authorization || '').replace('Bearer ', '');
  let userId, isAdmin;
  try {
    const p = jwt.verify(auth, process.env.JWT_SECRET);
    userId = p.id;
    isAdmin = p.email === ADMIN_EMAIL;
  } catch {
    return json(401, { error: 'Unauthorized' });
  }
  if (!isAdmin && userId !== BF.userId) return json(403, { error: 'Åtkomst nekad' });

  try {
    return json(200, buildSummary(await bfSales()));
  } catch (err) {
    return json(502, { error: err.message });
  }
};

export default modern(handler);
