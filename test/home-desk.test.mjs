// The desktop home page's "What happened?" box (index.html deskGo) and its hand-over to the complaint screen
// (assets/complaint-steps.js ccStepsWhat). How it looks is checked in a browser, not here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function desk({ text, steps = true, opens = true }) {
  const html = read('index.html'), at = html.indexOf('function deskGo(e){');
  assert.ok(at > 0, 'deskGo not found in index.html');
  const calls = { what: [], choice: 0, complain: 0 }, box = { value: text }, old = { value: '' };
  const els = { 'desk-what': box, 'inp-desc': old, 'cc-steps': { classList: { contains: () => opens } } };
  const ctx = vm.createContext({
    window: steps ? { ccStepsWhat: (v) => calls.what.push(v) } : {},
    document: { getElementById: (id) => els[id] || null },
    ccChoiceOpen: () => { calls.choice++; }, ccChoiceComplain: () => { calls.complain++; }, updateCC: () => {},
  });
  vm.runInContext(html.slice(at, html.indexOf('\n}', at) + 2) + '; deskGo', ctx)({ preventDefault() {} });
  return { calls, box, old };
}

test('home box: the text goes to the six steps once, then the box is empty', () => {
  const d = desk({ text: '  No heating since December 3. ' });
  assert.deepEqual(d.calls.what, ['No heating since December 3.']);
  assert.equal(d.box.value, '');
});

test('home box: empty opens the choice screen', () => {
  const d = desk({ text: '   ' });
  assert.equal(d.calls.choice, 1);
  assert.equal(d.calls.complain, 0);
});

test('home box: while another complaint waits, nothing is mixed in and the text stays', () => {
  const d = desk({ text: 'Second problem', opens: false });
  assert.equal(d.calls.what.length, 0);
  assert.equal(d.box.value, 'Second problem');
});

test('home box: without the six steps the classic form gets the text', () => {
  assert.equal(desk({ text: 'My story', steps: false }).old.value, 'My story');
});

test('home box: the complaint screen offers the hook', () => {
  assert.ok(read('assets/complaint-steps.js').includes('window.ccStepsWhat = function'));
});

test('home chips: each one lights a level of the route', () => {
  const html = read('index.html');
  const chips = html.slice(html.indexOf('<ul class="desk-chips"'), html.indexOf('</ul>', html.indexOf('<ul class="desk-chips"')));
  assert.equal((chips.match(/<a /g) || []).length, (chips.match(/<a data-lv="[pf]" /g) || []).length);
  assert.ok(html.includes('class="route-dove"'));
});
