import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zone, midnight, localDays, dailyCounts, dashUrl, dashRows, yearStart, queryUrl, monthRows, listRows, reasonOf, vercelPanel, LISTS } from './_vercel-analytics.js';

const NOW = Date.parse('2026-12-30T15:00:00Z');
const iso = t => new Date(t).toISOString();

const LA = 'America/Los_Angeles';
test('localDays: midnight to midnight in the owner\'s time zone', () => {
  const d = localDays(NOW, 3, LA);
  assert.deepEqual(d.map(x => [x.day, iso(x.since), iso(x.until)]), [
    ['2026-12-28', '2026-12-28T08:00:00.000Z', '2026-12-29T07:59:59.999Z'],
    ['2026-12-29', '2026-12-29T08:00:00.000Z', '2026-12-30T07:59:59.999Z'],
    ['2026-12-30', '2026-12-30T08:00:00.000Z', '2026-12-30T15:00:00.000Z']]);
  // 16:00 in Vancouver is already the next day in UTC, but still today here.
  assert.equal(localDays(Date.parse('2026-12-31T01:00:00Z'), 7, LA)[6].day, '2026-12-30');
  // Clock changes: a 23-hour and a 25-hour day; east of Greenwich too.
  assert.equal(midnight('2026-03-09', LA) - midnight('2026-03-08', LA), 23 * 3600000);
  assert.equal(midnight('2026-11-02', LA) - midnight('2026-11-01', LA), 25 * 3600000);
  assert.equal(iso(midnight('2026-12-30', 'Europe/Istanbul')), '2026-12-29T21:00:00.000Z');
  assert.equal(zone('Europe/Madrid'), 'Europe/Madrid'); assert.equal(zone('no/such'), LA); assert.equal(zone(''), LA);
  assert.equal(iso(yearStart(NOW)), '2026-01-01T00:00:00.000Z');
  assert.equal(iso(yearStart(Date.parse('2027-02-10T00:00:00Z'))), '2026-03-01T00:00:00.000Z');
});

test('queryUrl: project, team, dates as ISO, limit as a number', () => {
  const u = new URL(queryUrl('visits/aggregate', { since: NOW, by: 'day', limit: 10 }));
  assert.equal(u.origin + u.pathname, 'https://api.vercel.com/v1/query/web-analytics/visits/aggregate');
  assert.equal(u.searchParams.get('since'), '2026-12-30T15:00:00.000Z');
  assert.equal(u.searchParams.get('limit'), '10');
  assert.ok(u.searchParams.get('projectId') && u.searchParams.get('teamId'));
});

test('rows: months in order, empty rows dropped', () => {
  assert.deepEqual(monthRows([{ timestamp: '2026-12-01T00:00:00Z', pageviews: 2, visitors: 1 }, { timestamp: '2026-11-01T00:00:00Z', pageviews: 4, visitors: 2 }]).map(m => m.month), ['2026-11', '2026-12']);
  assert.deepEqual(listRows([{ country: 'CA', pageviews: 9, visitors: 4 }, { country: 'X', pageviews: 0, visitors: 0 }, { country: null, pageviews: 1, visitors: 1 }], 'country'),
    [{ key: 'CA', n: 9, visitors: 4 }, { key: '', n: 1, visitors: 1 }]);
  assert.equal(listRows([{ eventName: 'signup', count: 7, visitors: 5 }], 'eventName')[0].n, 7);
});

const reply = (status, data) => ({ ok: status === 200, status, json: async () => ({ data }) });
const store = () => { const sets = []; return { sets, redis: async cmds => { for (const c of cmds) if (c[0] === 'SET') sets.push(c); return cmds.map(() => null); } }; };

test('vercelPanel: no token, wrong token, analytics not found', async () => {
  const { redis, sets } = store();
  assert.deepEqual(await vercelPanel(redis, { token: ' ' }), { ok: false, reason: 'no_token' });
  assert.deepEqual(await vercelPanel(redis, { token: 't', now: NOW, get: async () => reply(403) }), { ok: false, reason: 'bad_token' });
  assert.deepEqual(await vercelPanel(redis, { token: 't', now: NOW, get: async () => reply(404) }), { ok: false, reason: 'not_found' });
  assert.equal(reasonOf(undefined), 'error');
  assert.equal(sets.length, 0); // a failure is never cached
});

test('vercelPanel: one list failing leaves the rest', async () => {
  const { redis, sets } = store(), seen = [];
  const get = async (url, opt) => {
    const u = new URL(url), by = u.searchParams.get('by');
    seen.push(opt.headers.Authorization);
    if (by === 'utmCampaign') return reply(402);
    if (by === 'hour') return reply(200, [{ pageviews: 15, visitors: 5 }, { pageviews: 5, visitors: 3 }]);
    if (u.pathname.endsWith('visits/count')) return reply(200, { pageviews: 200, visitors: 80 });
    return reply(200, [{ [by]: 'x', pageviews: 3, visitors: 2, timestamp: '2026-12-01T00:00:00Z' }]);
  };
  const p = await vercelPanel(redis, { days: 999, token: 't', now: NOW, get });
  assert.equal(p.ok, true); assert.equal(p.days, 28); assert.equal(p.daily.length, 28);
  assert.deepEqual(p.total, { views: 560, visitors: 224 }); assert.equal(p.approx, true);
  assert.deepEqual(p.before, { views: 200, visitors: 80 });
  assert.deepEqual(p.daily[27], { day: '2026-12-30', views: 20, visitors: 8 });
  assert.deepEqual(p.lists.campaigns, { error: 'plan' });
  assert.equal(p.lists.pages.rows[0].key, 'x');
  assert.deepEqual(Object.keys(p.lists), Object.keys(LISTS));
  assert.ok(seen.every(a => a === 'Bearer t'));
  assert.equal(sets.filter(c => c[1].includes(':day:')).length, 27); // today is not kept
  assert.ok(!JSON.stringify(sets).includes('Bearer'));
});

test('vercelPanel: a passing failure is cached only briefly, a plan limit as usual', async () => {
  const run = async status => {
    const { redis, sets } = store();
    const get = async url => (new URL(url).searchParams.get('by') === 'requestPath' ? reply(status) : reply(200, []));
    await vercelPanel(redis, { token: 't', now: NOW, get });
    return sets.find(c => c[1].startsWith('shield:vercel:v3:'))[4];
  };
  assert.equal(await run(500), 30);
  assert.equal(await run(429), 30);
  assert.equal(await run(402), 600);
});

test('dailyCounts: kept days are not asked again, fetched ones survive a failure', async () => {
  const db = new Map(), redis = async cmds => cmds.map(c => (c[0] === 'SET' ? (db.set(c[1], c[2]), 'OK') : db.get(c[1]) ?? null));
  const span = localDays(NOW, 14, LA);
  let calls = 0;
  const ask = bad => async (_, p) => { calls++; if (p.since === bad) throw Object.assign(new Error('x'), { status: 429 }); return [{ pageviews: 2, visitors: 1 }, { timestamp: '2020-01-01T00:00:00Z', pageviews: 9, visitors: 9 }]; };
  await assert.rejects(dailyCounts(redis, ask(span[0].since), span, LA, NOW));
  assert.equal(calls, 10); assert.equal(db.size, 9);
  const rows = await dailyCounts(redis, ask(), span, LA, NOW);
  assert.equal(calls, 15); assert.equal(rows.length, 14); assert.deepEqual(rows[0], { day: '2026-12-17', views: 2, visitors: 1 });
});

test('vercelPanel: last good numbers when Vercel does not answer, not for a refused token', async () => {
  const db = new Map(), redis = async cmds => cmds.map(c => (c[0] === 'SET' ? (db.set(c[1], c[2]), 'OK') : db.get(c[1]) ?? null));
  const run = (status, now) => vercelPanel(redis, { days: 7, token: 't', now, fresh: true, get: async u => reply(status, u.includes('by=hour') ? [{ pageviews: 2, visitors: 1 }] : []) });
  assert.equal((await run(200, NOW)).total.visitors, 7);
  const p = await run(500, NOW + 1000);
  assert.equal(p.stale, true); assert.equal(p.at, NOW); assert.equal(p.total.visitors, 7);
  assert.deepEqual(await run(403, NOW + 2000), { ok: false, reason: 'bad_token' });
});

test('vercelPanel: the days of Vercel\'s dashboard, with the owner\'s time zone', async () => {
  const { redis } = store(), asked = [];
  const get = async url => {
    if (!url.startsWith('https://vercel.com/')) return reply(200, []);
    const u = new URL(url); asked.push([u.searchParams.get('from'), u.searchParams.get('to'), u.searchParams.get('tz')]);
    return reply(200, { groups: { all: [{ key: '2026-12-29', total: 69, devices: 60 }, { key: '2026-12-30', total: 60, devices: 50 }, { key: '2026-12-23', total: 9, devices: 7 }] }, groupCount: 1 });
  };
  const p = await vercelPanel(redis, { days: 7, tz: LA, token: 't', now: NOW, get });
  assert.deepEqual(asked, [['2026-12-24T08:00:00.000Z', '2026-12-30T15:59:59.999Z', LA], ['2026-12-17T08:00:00.000Z', '2026-12-23T15:59:59.999Z', LA]]);
  assert.equal(p.approx, false); assert.deepEqual(p.daily[6], { day: '2026-12-30', views: 60, visitors: 50 });
  assert.deepEqual(p.total, { views: 129, visitors: 110 }); assert.deepEqual(p.before, { views: 9, visitors: 7 });
  assert.equal(new URL(dashUrl(NOW, NOW, LA)).origin, 'https://vercel.com');
  let threw = false; try { dashRows({ groups: { all: [{ key: '2026-12-30T05' }] } }, []); } catch { threw = true; }
  assert.ok(threw);
});
