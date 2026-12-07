import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPANIES, EXTERNAL, findCompany } from './_companies.js';

const SECTORS = ['telecom', 'banking', 'airline', 'delivery', 'insurance', 'retail', 'energy', 'carrental'];
const URL_OK = (u) => u === '' || /^https?:\/\//.test(u) || u.startsWith('/');

test('every company entry is complete and well formed', () => {
  const ids = new Set();
  for (const c of COMPANIES) {
    assert.ok(/^[a-z0-9]+$/.test(c.id), c.id);
    assert.ok(!ids.has(c.id), 'duplicate id ' + c.id); ids.add(c.id);
    assert.ok(c.name, c.id);
    assert.ok(SECTORS.includes(c.sector), c.id + ' sector');
    assert.ok(c.email === '' || /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(c.email), c.id + ' email');
    assert.ok(!/privacy|accessib/i.test(c.email), c.id + ': privacy/accessibility addresses are not complaint addresses');
    assert.ok(URL_OK(c.form) && URL_OK(c.source), c.id + ' urls');
    assert.ok(c.ext === '' || EXTERNAL[c.ext], c.id + ' ext');
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(c.checked), c.id + ' checked');
    assert.equal(typeof c.note, 'string');
  }
});

test('outside bodies all have a name and link', () => {
  for (const [k, v] of Object.entries(EXTERNAL)) assert.ok(v.name && URL_OK(v.url), k);
});

test('findCompany matches typed names and refuses vague ones', () => {
  assert.equal(findCompany('RBC')?.id, 'rbc');
  assert.equal(findCompany('td bank')?.id, 'td');
  assert.equal(findCompany('Videotron')?.id, 'videotron');
  assert.equal(findCompany('Air Canada flight 123')?.id, 'aircanada');
  assert.equal(findCompany('Canada'), null);
  assert.equal(findCompany('x'), null);
});
