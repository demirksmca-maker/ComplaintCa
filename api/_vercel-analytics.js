// Vercel panel of the owner's Dias Panel (/shield.html, ?vercel=1&days=7|14|28|90):
// Vercel Web Analytics numbers, kept apart from the Google ones. Visitors and
// page views for the chosen period against the same length of time just before
// it, per day, today so far, the last 12 months, and the top pages, sources,
// countries, devices, browsers, systems, custom events and campaigns.
// Vercel's days are UTC days. Needs VERCEL_ANALYTICS_TOKEN (a Vercel access
// token) in the project's environment variables. Cached 10 minutes in Upstash.
const API = 'https://api.vercel.com/v1/query/web-analytics';
const PROJECT_ID = 'prj_sXgyY2NrHQPRGROHhXzpFH6iLFLo', TEAM_ID = 'team_dkc5HTqETYu7r8yqijT7j7lP';
const CACHE_SECONDS = 600;
const D = 86400000;

export const VERCEL_DAYS = [7, 14, 28, 90];
// name → [dataset, dimension]. Each one may fail alone (a plan without
// campaigns, for example) and then carries its own error.
export const LISTS = {
  pages: ['visits', 'requestPath'], sources: ['visits', 'referrerHostname'], countries: ['visits', 'country'],
  devices: ['visits', 'deviceType'], browsers: ['visits', 'browserName'], systems: ['visits', 'osName'],
  events: ['events', 'eventName'], campaigns: ['visits', 'utmCampaign']
};

const ymd = t => new Date(t).toISOString().slice(0, 10);
const num = v => Number(v) || 0;

// This period (n UTC days, today included, up to now) and the one before it,
// cut at the same time of day so both hold the same length.
export function windows(now, n) {
  const start = Math.floor(now / D) * D - (n - 1) * D;
  return { cur: [start, now], prev: [start - n * D, now - n * D] };
}
// The last 12 calendar months (UTC), the running one included.
export function yearStart(now) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 11, 1);
}

export function queryUrl(path, params) {
  const u = new URL(`${API}/${path}`);
  u.searchParams.set('projectId', PROJECT_ID);
  u.searchParams.set('teamId', TEAM_ID);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, typeof v === 'number' && k !== 'limit' ? new Date(v).toISOString() : String(v));
  return u.toString();
}

// Every day of the window, oldest first; a day Vercel sent no row for is 0.
export function dailyRows(rows, from, n) {
  const by = new Map((rows || []).map(r => [String(r.timestamp).slice(0, 10), r]));
  return Array.from({ length: n }, (_, i) => {
    const day = ymd(from + i * D), r = by.get(day) || {};
    return { day, views: num(r.pageviews), visitors: num(r.visitors) };
  });
}
export function monthRows(rows) {
  return (rows || []).map(r => ({ month: String(r.timestamp).slice(0, 7), views: num(r.pageviews), visitors: num(r.visitors) }))
    .sort((a, b) => (a.month < b.month ? -1 : 1));
}
export function listRows(rows, dim) {
  return (rows || []).map(r => ({ key: r[dim] == null ? '' : String(r[dim]), n: num(r.count ?? r.pageviews), visitors: num(r.visitors) }))
    .filter(r => r.n || r.visitors);
}

// Why the main numbers are missing, in the panel's words.
export const reasonOf = status => (status === 401 || status === 403 ? 'bad_token' : status === 404 ? 'not_found' : status === 402 ? 'plan' : status === 429 ? 'busy' : 'error');

export async function vercelPanel(redis, { days = 28, fresh = false, now = Date.now(), token = process.env.VERCEL_ANALYTICS_TOKEN, get = fetch } = {}) {
  const n = VERCEL_DAYS.includes(days) ? days : 28;
  const key = String(token || '').trim();
  if (!key) return { ok: false, reason: 'no_token' };
  const cacheKey = `shield:vercel:v1:${n}`;
  if (!fresh) {
    const [hit] = await redis([['GET', cacheKey]]);
    if (hit) { try { return JSON.parse(hit); } catch { /* refetch */ } }
  }
  const ask = async (path, params) => {
    const r = await get(queryUrl(path, params), { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Object.assign(new Error(`vercel ${r.status}`), { status: r.status });
    return (await r.json()).data;
  };
  const w = windows(now, n), range = { since: w.cur[0], until: w.cur[1] };
  const soft = p => p.then(rows => ({ rows }), e => ({ error: reasonOf(e.status) }));
  const lists = Object.entries(LISTS);
  let total, daily, before, months, parts;
  try {
    [total, daily, before, months, ...parts] = await Promise.all([
      ask('visits/count', range),
      ask('visits/aggregate', { ...range, by: 'day', limit: 100 }),
      soft(ask('visits/count', { since: w.prev[0], until: w.prev[1] })),
      soft(ask('visits/aggregate', { since: yearStart(now), until: now, by: 'month', limit: 100 }).then(monthRows)),
      ...lists.map(([, [set, dim]]) => soft(ask(`${set}/aggregate`, { ...range, by: dim, limit: 10 }).then(rows => listRows(rows, dim))))
    ]);
  } catch (e) {
    return { ok: false, reason: reasonOf(e.status) };
  }
  const sums = d => ({ views: num(d && d.pageviews), visitors: num(d && d.visitors) });
  const out = {
    ok: true, at: now, days: n, from: ymd(w.cur[0]), to: ymd(now),
    total: sums(total), before: before.error ? null : sums(before.rows),
    daily: dailyRows(daily, w.cur[0], n), months,
    lists: Object.fromEntries(lists.map(([name], i) => [name, parts[i]]))
  };
  // A part that failed for a passing reason is asked again soon.
  const passing = [before, months, ...parts].some(p => p.error === 'busy' || p.error === 'error');
  await redis([['SET', cacheKey, JSON.stringify(out), 'EX', passing ? 30 : CACHE_SECONDS]]).catch(() => {});
  return out;
}
