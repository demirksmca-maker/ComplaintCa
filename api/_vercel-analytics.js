// Vercel panel of the owner's Dias Panel (/shield.html, ?vercel=1&days=7|14|28|90):
// Vercel Web Analytics numbers, kept apart from the Google ones. Visitors and
// page views for the chosen period against the same length of time just before
// it, per day, today so far, the last 12 months, and the top pages, sources,
// countries, devices, browsers, systems, custom events and campaigns.
// Days are the owner's own days (the browser's time zone). The documented API
// only gives whole UTC days, so they come from the address Vercel's own
// dashboard uses (DASH). It is not documented: if it stops answering, each day
// is added up from the documented hourly rows (`approx`: a visitor who stays
// over an hour mark counts twice) and finished days are kept in Upstash. When
// nothing answers, the last good numbers are served as `stale`.
// Needs VERCEL_ANALYTICS_TOKEN (a Vercel access token) in the project's
// environment variables.
// Cached 10 minutes in Upstash.
const API = 'https://api.vercel.com/v1/query/web-analytics';
const DASH = 'https://vercel.com/api/web-analytics/v2/timeseries';
const PROJECT_ID = 'prj_sXgyY2NrHQPRGROHhXzpFH6iLFLo', TEAM_ID = 'team_dkc5HTqETYu7r8yqijT7j7lP';
const CACHE_SECONDS = 600, DAY_SECONDS = 200 * 86400, LAST_SECONDS = 7 * 86400;
const D = 86400000, HOUR = 3600000, SETTLED = 3 * 3600000, AT_ONCE = 10;
export const TZ = 'America/Los_Angeles';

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

export function zone(tz) {
  try { return tz && String(tz).length < 60 ? new Intl.DateTimeFormat('en-US', { timeZone: String(tz) }).resolvedOptions().timeZone : TZ; } catch { return TZ; }
}
const localDay = (t, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
// The instant a calendar day starts in a time zone (clock changes included).
export function midnight(day, tz) {
  const utc = Date.parse(day + 'T00:00:00Z');
  const wall = t => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(t).map(x => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  };
  const guess = utc - (wall(utc) - utc);
  return guess - (wall(guess) - utc);
}
// The last n local days, today included, oldest first: { day, since, until }.
export function localDays(now, n, tz) {
  const today = Date.parse(localDay(now, tz) + 'T00:00:00Z');
  return Array.from({ length: n }, (_, i) => {
    const t = today - (n - 1 - i) * D;
    return { day: ymd(t), since: midnight(ymd(t), tz), until: Math.min(now, midnight(ymd(t + D), tz) - 1) };
  });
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

const addUp = rows => rows.reduce((s, r) => ({ views: s.views + num(r.pageviews ?? r.views), visitors: s.visitors + num(r.visitors) }), { views: 0, visitors: 0 });
// The same days as Vercel's dashboard shows; a day without a row is 0.
export function dashUrl(since, until, tz) {
  const u = new URL(DASH), end = Math.ceil((until + 1) / HOUR) * HOUR - 1;
  for (const [k, v] of Object.entries({ environment: 'production', filter: '{}', from: new Date(since).toISOString(), to: new Date(end).toISOString(), projectId: PROJECT_ID, teamId: TEAM_ID, tz })) u.searchParams.set(k, v);
  return u.toString();
}
export function dashRows(data, days) {
  const all = data && data.groups && data.groups.all;
  if (!Array.isArray(all) || !all.every(r => /^\d{4}-\d\d-\d\d$/.test(r.key))) throw new Error('dashboard answer changed');
  const by = new Map(all.map(r => [r.key, r]));
  return days.map(d => { const r = by.get(d.day) || {}; return { day: d.day, views: num(r.total), visitors: num(r.devices) }; });
}
// Fallback: each day from the hourly rows. Finished days come from Upstash when they are
// there; what was fetched is kept even if another day fails, so a retry is short.
export async function dailyCounts(redis, ask, days, tz, now) {
  const keyOf = d => `shield:vercel:day:v2:${tz}:${d.day}`;
  const kept = await redis(days.map(d => ['GET', keyOf(d)])).catch(() => []);
  const rows = days.map((d, i) => { try { return kept[i] ? JSON.parse(kept[i]) : null; } catch { return null; } });
  const todo = days.map((_, i) => i).filter(i => !rows[i]), save = [];
  let failed = null;
  for (let k = 0; k < todo.length && !failed; k += AT_ONCE) {
    await Promise.all(todo.slice(k, k + AT_ONCE).map(async i => {
      const d = days[i];
      try {
        const hours = await ask('visits/aggregate', { since: d.since, until: d.until, by: 'hour', limit: 100 });
        rows[i] = { day: d.day, ...addUp((hours || []).filter(h => { const t = Date.parse(h.timestamp); return !(t < d.since || t > d.until); })) };
        if (now - d.until > SETTLED) save.push(['SET', keyOf(d), JSON.stringify(rows[i]), 'EX', DAY_SECONDS]);
      } catch (e) { failed = failed || e; }
    }));
  }
  if (save.length) await redis(save).catch(() => {});
  if (failed) throw failed;
  return rows;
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

export async function vercelPanel(redis, { days = 28, fresh = false, tz: asked, now = Date.now(), token = process.env.VERCEL_ANALYTICS_TOKEN, get = fetch } = {}) {
  const n = VERCEL_DAYS.includes(days) ? days : 28;
  const key = String(token || '').trim();
  if (!key) return { ok: false, reason: 'no_token' };
  const tz = zone(asked), cacheKey = `shield:vercel:v3:${tz}:${n}`, lastKey = `shield:vercel:last:v3:${tz}:${n}`;
  if (!fresh) {
    const [hit] = await redis([['GET', cacheKey]]);
    if (hit) { try { return JSON.parse(hit); } catch { /* refetch */ } }
  }
  const read = async url => {
    const r = await get(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Object.assign(new Error(`vercel ${r.status}`), { status: r.status });
    return (await r.json()).data;
  };
  const ask = (path, params) => read(queryUrl(path, params));
  const span = localDays(now, n, tz), range = { since: span[0].since, until: now };
  // The period before: the n days just before it, cut at the same time of day.
  const past = localDays(span[0].since - 1, n, tz), prev = { since: past[0].since, until: now - n * D };
  let approx = false;
  const dash = async (days, until) => dashRows(await read(dashUrl(days[0].since, until, tz)), days);
  const soft = p => p.then(rows => ({ rows }), e => ({ error: reasonOf(e.status) }));
  const lists = Object.entries(LISTS);
  let daily, before, months, parts;
  try {
    [daily, before, months, ...parts] = await Promise.all([
      dash(span, now).catch(e => { console.error('vercel dashboard days:', e.message); approx = true; return dailyCounts(redis, ask, span, tz, now); }),
      soft(dash(past, prev.until).then(addUp, () => ask('visits/count', prev).then(d => addUp([d || {}])))),
      soft(ask('visits/aggregate', { since: yearStart(now), until: now, by: 'month', limit: 100 }).then(monthRows)),
      ...lists.map(([, [set, dim]]) => soft(ask(`${set}/aggregate`, { ...range, by: dim, limit: 10 }).then(rows => listRows(rows, dim))))
    ]);
  } catch (e) {
    const reason = reasonOf(e.status);
    if (reason === 'busy' || reason === 'error') {
      const [last] = await redis([['GET', lastKey]]).catch(() => []);
      if (last) { try { return { ...JSON.parse(last), stale: true }; } catch { /* unreadable */ } }
    }
    return { ok: false, reason };
  }
  const out = {
    ok: true, at: now, days: n, tz, approx, from: span[0].day, to: span[n - 1].day,
    // As on Vercel's dashboard: the days added up.
    total: addUp(daily), before: before.error ? null : before.rows,
    daily, months,
    lists: Object.fromEntries(lists.map(([name], i) => [name, parts[i]]))
  };
  // A part that failed for a passing reason is asked again soon.
  const passing = [before, months, ...parts].some(p => p.error === 'busy' || p.error === 'error');
  await redis([['SET', cacheKey, JSON.stringify(out), 'EX', passing ? 30 : CACHE_SECONDS], ['SET', lastKey, JSON.stringify(out), 'EX', LAST_SECONDS]]).catch(() => {});
  return out;
}
