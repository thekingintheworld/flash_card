// Saving and loading: data must survive a "reload" (a new store reading the same storage).
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

const TODAY = '2026-12-22';

// Works like window.localStorage: strings only.
function fakeStorage() {
  const data = new Map();
  return {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k),
    raw: data
  };
}

test('first run loads the 20 seed cards', () => {
  const r = L.createStore(fakeStorage()).load(TODAY);
  assert.equal(r.firstRun, true);
  assert.equal(r.state.cards.length, 20);
});

test('cards, progress and settings survive a reload', () => {
  const storage = fakeStorage();
  const first = L.createStore(storage).load(TODAY).state;
  first.cards[0] = L.applyGrade(first.cards[0], true, TODAY);
  first.cards[1] = Object.assign({}, first.cards[1], { example: 'Children are vulnerable to colds.', khmer: 'ងាយរងគ្រោះ' });
  first.cards.push(L.makeCard({ word: 'resilient', meaning: 'able to recover', tags: ['reading'] }, TODAY));
  first.reviewDays.push(TODAY);
  first.settings.theme = 'dark';
  first.settings.reverse = true;
  L.createStore(storage).save(first);

  const reloaded = L.createStore(storage).load(TODAY);
  assert.equal(reloaded.firstRun, false);
  assert.deepEqual(reloaded.state, first);
});

test('deleting every card does not bring the seed cards back', () => {
  const storage = fakeStorage();
  const s = L.createStore(storage).load(TODAY).state;
  s.cards = [];
  L.createStore(storage).save(s);
  assert.equal(L.createStore(storage).load(TODAY).state.cards.length, 0);
});

test('unreadable saved data is kept in a backup key, not thrown away', () => {
  const storage = fakeStorage();
  storage.setItem(L.STORAGE_KEY, '{broken');
  const r = L.createStore(storage).load(TODAY);
  assert.equal(r.recovered, true);
  assert.equal(storage.getItem(L.STORAGE_KEY + '-unreadable-backup'), '{broken');
  assert.equal(r.state.cards.length, 20);
});
