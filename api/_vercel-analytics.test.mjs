import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windows, yearStart, queryUrl, dailyRows, monthRows, listRows, reasonOf, vercelPanel, LISTS } from './_vercel-analytics.js';

const NOW = Date.parse('2026-12-30T15:00:00Z');
const iso = t => new Date(t).toISOString();

test('windows: today included, the one before has the same length', () => {
  const w = windows(NOW, 7);
  assert.deepEqual(w.cur.map(iso), ['2026-12-24T00:00:00.000Z', '2026-12-30T15:00:00.000Z']);
  assert.deepEqual(w.prev.map(iso), ['2026-12-17T00:00:00.000Z', '2026-12-23T15:00:00.000Z']);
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

test('rows: missing days are 0, months in order, empty rows dropped', () => {
  const d = dailyRows([{ timestamp: '2026-12-29T00:00:00.000Z', pageviews: 5, visitors: 3 }], Date.parse('2026-12-28T00:00:00Z'), 3);
  assert.deepEqual(d, [{ day: '2026-12-28', views: 0, visitors: 0 }, { day: '2026-12-29', views: 5, visitors: 3 }, { day: '2026-12-30', views: 0, visitors: 0 }]);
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
    if (u.pathname.endsWith('visits/count')) return reply(200, { pageviews: 200, visitors: 80 });
    if (by === 'day') return reply(200, [{ timestamp: '2026-12-30T00:00:00.000Z', pageviews: 20, visitors: 8 }]);
    return reply(200, [{ [by]: 'x', pageviews: 3, visitors: 2, timestamp: '2026-12-01T00:00:00Z' }]);
  };
  const p = await vercelPanel(redis, { days: 999, token: 't', now: NOW, get });
  assert.equal(p.ok, true); assert.equal(p.days, 28); assert.equal(p.daily.length, 28);
  assert.deepEqual(p.total, { views: 200, visitors: 80 });
  assert.deepEqual(p.daily[27], { day: '2026-12-30', views: 20, visitors: 8 });
  assert.deepEqual(p.lists.campaigns, { error: 'plan' });
  assert.equal(p.lists.pages.rows[0].key, 'x');
  assert.deepEqual(Object.keys(p.lists), Object.keys(LISTS));
  assert.ok(seen.every(a => a === 'Bearer t'));
  assert.equal(sets.length, 1); assert.ok(!JSON.stringify(sets).includes('Bearer'));
});

test('vercelPanel: a passing failure is cached only briefly, a plan limit as usual', async () => {
  const run = async status => {
    const { redis, sets } = store();
    const get = async url => (new URL(url).searchParams.get('by') === 'requestPath' ? reply(status) : reply(200, []));
    await vercelPanel(redis, { token: 't', now: NOW, get });
    return sets[0][4];
  };
  assert.equal(await run(500), 30);
  assert.equal(await run(429), 30);
  assert.equal(await run(402), 600);
});
