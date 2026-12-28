/**
 * Black Friday 2026 för DB Golf / TeeBox: avslutad kampanj, visas som sammanfattning i dashboarden.
 *
 * Annonssiffrorna är slutsiffror avlästa i Meta Annonshanteraren 2026-12-28 och ligger frysta här.
 * Inget hämtas från Meta längre (kampanjen är slut och annonserna avstängda).
 * Sålda kort läses ur manual_conversions (köpen gjordes i MATCHi, där pixeln inte mäter).
 */

export const BF = {
  userId: 6,
  customer: 'DB Golf / TeeBox',
  title: 'Black Friday 2026',
  offer: '6 timmar för 1 500 kr',
  campaignNames: { cold: 'TB_Trafik_2026H2', warm: 'TB_Varm_2026H2' },
  // Erbjudandet gällde 25–27 nov 2026.
  days: ['2026-11-25', '2026-11-26', '2026-11-27'],
  totalBudget: 2000,
  // Köp räknas från dagen före start (första kortet såldes 24 nov).
  salesSince: '2026-11-20',
  readAt: '2026-12-28',
};

// Per annons, 25–27 nov 2026 (erbjudandets dagar).
export const BF_ADS = [
  { name: 'TB_BF_Spara780', role: 'cold', spend: 676.98, impressions: 5619, reach: 4893, link_clicks: 139, clicks: 139, landing_views: 120 },
  { name: 'TB_BF_6tim1500_Pris', role: 'cold', spend: 416.81, impressions: 4703, reach: 3599, link_clicks: 73, clicks: 84, landing_views: 65 },
  { name: 'TB_BF_Ganget', role: 'cold', spend: 16.71, impressions: 416, reach: 383, link_clicks: 0, clicks: 1, landing_views: 0 },
  { name: 'TB_BF_6tim1500_Pris_Varm', role: 'warm', spend: 252.19, impressions: 2333, reach: 1440, link_clicks: 60, clicks: 70, landing_views: 56 },
  { name: 'TB_BF_Spara780_Varm', role: 'warm', spend: 74.11, impressions: 652, reach: 539, link_clicks: 12, clicks: 15, landing_views: 11 },
  { name: 'TB_BF_Ganget_Varm', role: 'warm', spend: 45.12, impressions: 511, reach: 379, link_clicks: 10, clicks: 18, landing_views: 12 },
];

// Hela kontots summering för samma annonser (räckvidden går inte att summera per annons).
export const BF_TOTALS = { spend: 1481.92, impressions: 14234, reach: 10334, link_clicks: 294, clicks: 327, landing_views: 264 };

// Annonskostnad utanför erbjudandets dagar: annonserna gick igång 24 nov och stängdes först 5 dec.
export const BF_OUTSIDE = {
  before: { label: 'Före start (24 nov)', spend: 115.38 },
  after: { label: 'Efter erbjudandet (28 nov – 5 dec)', spend: 2046.52 },
};

const num = (v) => Number(v || 0);
const round2 = (v) => Math.round(v * 100) / 100;
const isBfName = (name = '') => /(^|[^a-z])bf([^a-z]|$)|black\s*-?\s*friday/i.test(name);

export function isBfSale(sale) {
  return isBfName(sale?.notes || '');
}

/**
 * sales: [{conversion_date, courses_sold, revenue_sek, notes}] ur manual_conversions.
 * Bara rader märkta BF / Black Friday räknas. Alla sålda kort räknas, oavsett om köparen kom från en annons.
 */
export function buildSummary(sales = []) {
  const mine = sales.filter(isBfSale);
  const cards = mine.reduce((sum, s) => sum + Math.round(num(s.courses_sold)), 0);
  const revenue = round2(mine.reduce((sum, s) => sum + num(s.revenue_sek), 0));
  const t = BF_TOTALS;
  const spendAll = round2(t.spend + BF_OUTSIDE.before.spend + BF_OUTSIDE.after.spend);
  return {
    title: BF.title,
    customer: BF.customer,
    offer: BF.offer,
    period: { from: BF.days[0], to: BF.days.at(-1) },
    status: 'ended',
    read_at: BF.readAt,
    budget: BF.totalBudget,
    // Under erbjudandets dagar.
    totals: {
      ...t,
      cpc: t.link_clicks > 0 ? t.spend / t.link_clicks : null,
      cost_per_landing_view: t.landing_views > 0 ? t.spend / t.landing_views : null,
    },
    spend: {
      during: t.spend,
      before: BF_OUTSIDE.before.spend,
      after: BF_OUTSIDE.after.spend,
      before_label: BF_OUTSIDE.before.label,
      after_label: BF_OUTSIDE.after.label,
      all: spendAll,
      over_budget: round2(Math.max(0, spendAll - BF.totalBudget)),
    },
    // Kostnad per kort och ROAS räknas på all annonskostnad för BF-annonserna.
    sales: {
      cards,
      revenue,
      cost_per_card: cards > 0 ? spendAll / cards : null,
      roas: spendAll > 0 && revenue > 0 ? revenue / spendAll : null,
    },
    ads: BF_ADS.map((a) => ({ ...a, cpc: a.link_clicks > 0 ? a.spend / a.link_clicks : null })),
  };
}
