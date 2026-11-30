// GA4 Data API: sessioner från Meta/betald trafik och boka-klick per dag.
// GA4_PROPERTY_ID kan innehålla flera egendomar, kommaseparerade
// (t.ex. dbgolf.se och teebox.se). Dagarna summeras över egendomarna.

export function parsePropertyIds(value) {
  return [...new Set(String(value || '').split(',').map((s) => s.trim()).filter(Boolean))];
}

const PAID_SOCIAL = [
  { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'CONTAINS', value: 'facebook' } } },
  { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'CONTAINS', value: 'instagram' } } },
];

export function reportBodies(days, bokaEvent) {
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: 'today' }];
  return {
    sessions: {
      dateRanges,
      dimensions: [{ name: 'date' }],
      metrics: [{ name: 'sessions' }, { name: 'eventCount' }],
      dimensionFilter: {
        orGroup: {
          expressions: [
            ...PAID_SOCIAL,
            { filter: { fieldName: 'sessionMedium', stringFilter: { matchType: 'CONTAINS', value: 'cpc' } } },
          ],
        },
      },
    },
    // Separat rapport för boka-klick (specifikt event)
    boka: {
      dateRanges,
      dimensions: [{ name: 'date' }],
      metrics: [{ name: 'eventCount' }],
      dimensionFilter: {
        andGroup: {
          expressions: [
            { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: bokaEvent } } },
            { orGroup: { expressions: PAID_SOCIAL } },
          ],
        },
      },
    },
  };
}

const isoDate = (yyyymmdd) => `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;

function rowsByDate(data) {
  const map = {};
  for (const row of data.rows || []) map[isoDate(row.dimensionValues[0].value)] = parseInt(row.metricValues[0].value || 0);
  return map;
}

// Ett felsvar från GA4 (t.ex. saknad åtkomst) får inte se ut som "ingen trafik".
export function toDaily(sessData, bokaData) {
  const err = sessData?.error || bokaData?.error;
  if (err) throw new Error(err.message || err.status || 'okänt GA4-fel');
  const sess = rowsByDate(sessData);
  const boka = rowsByDate(bokaData);
  return [...new Set([...Object.keys(sess), ...Object.keys(boka)])].sort().map((date) => ({
    date,
    sessions: sess[date] || 0,
    boka_clicks: boka[date] || 0,
  }));
}

export function mergeDaily(lists) {
  const byDate = {};
  for (const list of lists) {
    for (const d of list) {
      const t = (byDate[d.date] ||= { date: d.date, sessions: 0, boka_clicks: 0 });
      t.sessions += d.sessions;
      t.boka_clicks += d.boka_clicks;
    }
  }
  return Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
}

export async function runReports(propertyIds, accessToken, days, bokaEvent, fetchImpl = fetch) {
  const bodies = reportBodies(days, bokaEvent);
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  const results = await Promise.all(propertyIds.map(async (id) => {
    const url = `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`;
    try {
      const [s, b] = await Promise.all([
        fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(bodies.sessions) }).then((r) => r.json()),
        fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(bodies.boka) }).then((r) => r.json()),
      ]);
      return { id, daily: toDaily(s, b) };
    } catch (e) {
      return { id, daily: [], error: e.message };
    }
  }));
  const ok = results.filter((r) => !r.error);
  return {
    daily: mergeDaily(ok.map((r) => r.daily)),
    properties: results.map((r) => ({
      id: r.id,
      sessions: r.daily.reduce((s, d) => s + d.sessions, 0),
      boka_clicks: r.daily.reduce((s, d) => s + d.boka_clicks, 0),
      ...(r.error ? { error: r.error } : {}),
    })),
    errors: results.filter((r) => r.error).map((r) => ({ property: r.id, error: r.error })),
  };
}
