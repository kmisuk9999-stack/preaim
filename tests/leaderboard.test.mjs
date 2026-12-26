// PREAIM — leaderboard.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Leaderboard, normalizeEntry, compareEntries, buildEntry,
  LEADERBOARD_KEY, LEADERBOARD_MAX,
} from '../src/leaderboard.js';

function mem() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
}

function entry(score, name = 'ABC', at = '2026-12-27T01:00:00.000Z', id = null) {
  return {
    id: id || `${name}-${score}-${at}`,
    name, score, accuracy: 0.5, avgReactionMs: 300, avgPreAim: 0.6,
    bestStreak: 4, headshots: 2, hits: 10, shots: 20, tier: 'B', sessionMs: 60000, at,
  };
}

test('normalizeEntry rejects garbage and clamps ranges', () => {
  assert.equal(normalizeEntry(null), null);
  assert.equal(normalizeEntry({}), null);
  assert.equal(normalizeEntry({ score: 'nope' }), null);
  assert.equal(normalizeEntry({ score: -10 }), null);

  const e = normalizeEntry({
    score: 1234.6, name: 'abcdef', accuracy: 7, avgPreAim: -2, avgReactionMs: 300.4,
    bestStreak: -3, headshots: 2.2, at: 'not-a-date', tier: 'GOLD', id: '',
  });
  assert.equal(e.score, 1235);
  assert.equal(e.name, 'ABC');
  assert.equal(e.accuracy, 1);
  assert.equal(e.avgPreAim, 0);
  assert.equal(e.avgReactionMs, 300);
  assert.equal(e.bestStreak, 0);
  assert.equal(e.headshots, 2);
  assert.equal(e.at, new Date(0).toISOString());
  assert.equal(e.tier, 'GO');
  assert.ok(e.id.length > 0);
});

test('compareEntries: score desc, then earlier run wins', () => {
  const early = normalizeEntry(entry(5000, 'AAA', '2026-12-27T01:00:00.000Z'));
  const late = normalizeEntry(entry(5000, 'BBB', '2026-12-27T02:00:00.000Z'));
  const high = normalizeEntry(entry(6000, 'CCC', '2026-12-27T03:00:00.000Z'));
  const sorted = [late, early, high].sort(compareEntries);
  assert.deepEqual(sorted.map((e) => e.name), ['CCC', 'AAA', 'BBB']);
});

test('add: returns rank and new-best flag; top() is sorted', () => {
  const lb = new Leaderboard({ storage: mem() });
  const r1 = lb.add(entry(3000, 'AAA'));
  assert.equal(r1.rank, 1);
  assert.equal(r1.isBest, true);
  const r2 = lb.add(entry(5000, 'BBB'));
  assert.equal(r2.rank, 1);
  assert.equal(r2.isBest, true);
  const r3 = lb.add(entry(4000, 'CCC'));
  assert.equal(r3.rank, 2);
  assert.equal(r3.isBest, false);
  assert.equal(r3.best, 5000);
  assert.deepEqual(lb.top(2).map((e) => e.score), [5000, 4000]);
  assert.equal(lb.size(), 3);
  assert.equal(lb.best().name, 'BBB');
  assert.equal(lb.rankOf(4500), 2);
  assert.equal(lb.rankOf(9000), 1);
  assert.equal(lb.rankOf(100), 4);
});

test('persistence: a new instance reads what was saved; corrupt data is dropped', () => {
  const storage = mem();
  const lb = new Leaderboard({ storage });
  lb.add(entry(7000, 'XYZ'));
  const reloaded = new Leaderboard({ storage });
  assert.equal(reloaded.size(), 1);
  assert.equal(reloaded.best().score, 7000);

  storage.setItem(LEADERBOARD_KEY, '{not json');
  assert.equal(new Leaderboard({ storage }).size(), 0);

  storage.setItem(LEADERBOARD_KEY, JSON.stringify([{ score: 1 }, null, 'x', { score: 'bad' }]));
  const partial = new Leaderboard({ storage });
  assert.equal(partial.size(), 1);
  assert.equal(partial.best().score, 1);

  // duplicates are collapsed by id
  const dup = entry(2222, 'DUP', '2026-12-27T01:00:00.000Z', 'same-id');
  storage.setItem(LEADERBOARD_KEY, JSON.stringify([dup, dup]));
  assert.equal(new Leaderboard({ storage }).size(), 1);
});

test('the board is capped at LEADERBOARD_MAX and keeps the best runs', () => {
  const lb = new Leaderboard({ storage: mem() });
  for (let i = 0; i < LEADERBOARD_MAX + 30; i += 1) {
    lb.add(entry(i, 'AAA', `2026-12-27T01:00:${String(i % 60).padStart(2, '0')}.000Z`, `id-${i}`));
  }
  assert.equal(lb.size(), LEADERBOARD_MAX);
  assert.equal(lb.best().score, LEADERBOARD_MAX + 29);
  assert.equal(lb.entries[lb.entries.length - 1].score, 30);
});

test('clear empties memory and storage; CSV export has a header and one row per run', () => {
  const storage = mem();
  const lb = new Leaderboard({ storage });
  lb.add(entry(4100, 'AAA'));
  lb.add(entry(4200, 'BBB'));
  const csv = lb.toCSV().split('\n');
  assert.equal(csv.length, 3);
  assert.ok(csv[0].startsWith('rank,id,name,score'));
  assert.ok(csv[1].includes(',BBB,4200,'));
  lb.clear();
  assert.equal(lb.size(), 0);
  assert.equal(storage.getItem(LEADERBOARD_KEY), null);
});

test('handles a broken storage politely', () => {
  const broken = {
    getItem() { throw new Error('nope'); },
    setItem() { throw new Error('nope'); },
    removeItem() { throw new Error('nope'); },
  };
  const lb = new Leaderboard({ storage: broken });
  assert.equal(lb.size(), 0);
  const r = lb.add(entry(100, 'AAA'));
  assert.equal(r.rank, 1);
  assert.equal(lb.save(), false);
  lb.clear();
  assert.equal(lb.size(), 0);
});

test('buildEntry maps engine stats into a valid entry', () => {
  const stats = {
    score: 7700, tier: 'B', accuracy: 0.72, avgReactionMs: 278.6, avgPreAim: 0.81,
    bestStreak: 9, headshots: 4, hits: 18, shots: 25, sessionMs: 60000,
  };
  const e = buildEntry({ name: 'jr', stats, at: '2026-12-27T05:00:00.000Z' });
  assert.equal(e.name, 'JR');
  assert.equal(e.score, 7700);
  assert.equal(e.avgReactionMs, 279);
  assert.equal(e.accuracy, 0.72);
  assert.equal(e.tier, 'B');
  assert.equal(e.at, '2026-12-27T05:00:00.000Z');
  assert.ok(e.id.startsWith('run-'));
});
