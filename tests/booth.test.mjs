// PREAIM — booth.test.mjs
// The whole kiosk flow (attract -> name -> countdown -> play -> result -> attract)
// is a pure reducer, so it can be exercised without a browser.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createBoothState, boothReduce, countdownLeft, countdownNumber, resultLeft,
  defaultSettings, sanitizeSettings, SCREENS, NAME_IDLE_MS,
} from '../src/booth.js';
import { COUNTDOWN_MS, RESULT_HOLD_MS, SESSION_DEFAULT_MS, SESSION_CHOICES_MS } from '../src/engine.js';
import { Leaderboard, buildEntry } from '../src/leaderboard.js';
import { simulateRun } from '../src/engine.js';

test('starts on the attract screen with safe default settings', () => {
  const s = createBoothState({ now: 1000 });
  assert.equal(s.screen, 'attract');
  assert.equal(s.name, '');
  assert.deepEqual(s.settings, defaultSettings());
  assert.equal(s.settings.sessionMs, SESSION_DEFAULT_MS);
  assert.deepEqual(SCREENS, ['attract', 'name', 'countdown', 'play', 'result']);
});

test('attract -> name -> initials -> countdown', () => {
  let s = createBoothState({ now: 0 });
  s = boothReduce(s, { type: 'START', now: 100 });
  assert.equal(s.screen, 'name');
  assert.equal(s.screenEnteredAt, 100);

  s = boothReduce(s, { type: 'NAME_CHAR', char: 'j', now: 200 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'r', now: 300 });
  assert.equal(s.name, 'JR');
  assert.equal(s.screen, 'name');

  s = boothReduce(s, { type: 'NAME_CHAR', char: '!', now: 350 });
  assert.equal(s.name, 'JR', 'punctuation ignored');

  s = boothReduce(s, { type: 'NAME_CHAR', char: '7', now: 400 });
  assert.equal(s.name, 'JR7');
  assert.equal(s.screen, 'countdown', 'third character auto-confirms');
  assert.equal(s.playStartedAt, null);

  s = boothReduce(s, { type: 'NAME_CHAR', char: 'X', now: 450 });
  assert.equal(s.name, 'JR7', 'no input after leaving the name screen');
});

test('backspace removes letters; skip uses YOU; confirm uses typed name', () => {
  let s = createBoothState({ now: 0 });
  s = boothReduce(s, { type: 'START', now: 10 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'a', now: 20 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'b', now: 30 });
  s = boothReduce(s, { type: 'NAME_DEL', now: 40 });
  assert.equal(s.name, 'A');
  s = boothReduce(s, { type: 'NAME_SKIP', now: 50 });
  assert.equal(s.screen, 'countdown');
  assert.equal(s.name, 'A');

  let t = createBoothState({ now: 0 });
  t = boothReduce(t, { type: 'START', now: 10 });
  t = boothReduce(t, { type: 'NAME_SKIP', now: 20 });
  assert.equal(t.name, 'YOU');
  assert.equal(t.screen, 'countdown');

  let u = createBoothState({ now: 0 });
  u = boothReduce(u, { type: 'START', now: 10 });
  u = boothReduce(u, { type: 'NAME_CHAR', char: 'k', now: 20 });
  u = boothReduce(u, { type: 'NAME_CONFIRM', now: 30 });
  assert.equal(u.name, 'K');
  assert.equal(u.screen, 'countdown');
});

test('countdown numbers and the transition into play', () => {
  let s = createBoothState({ now: 0 });
  s = boothReduce(s, { type: 'START', now: 0 });
  s = boothReduce(s, { type: 'NAME_SKIP', now: 1000 });
  assert.equal(s.screen, 'countdown');
  assert.equal(countdownLeft(s, 1000), COUNTDOWN_MS);
  assert.equal(countdownNumber(s, 1000), 3);
  assert.equal(countdownNumber(s, 1999), 3);
  assert.equal(countdownNumber(s, 2000), 2);
  assert.equal(countdownNumber(s, 3000), 1);
  assert.equal(countdownNumber(s, 3999), 1);
  assert.equal(countdownLeft(s, 3999), 1);

  // one millisecond early: still waiting
  s = boothReduce(s, { type: 'TICK', now: 1000 + COUNTDOWN_MS - 1 });
  assert.equal(s.screen, 'countdown');
  s = boothReduce(s, { type: 'TICK', now: 1000 + COUNTDOWN_MS });
  assert.equal(s.screen, 'play');
  assert.equal(s.playStartedAt, 1000 + COUNTDOWN_MS);
  assert.equal(countdownLeft(s, 99999), 0);
});

test('play -> result -> auto-reset to attract after RESULT_HOLD_MS', () => {
  let s = createBoothState({ now: 0 });
  s = boothReduce(s, { type: 'START', now: 0 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'a', now: 1 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'c', now: 2 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'e', now: 3 });
  s = boothReduce(s, { type: 'TICK', now: 3 + COUNTDOWN_MS });
  assert.equal(s.screen, 'play');

  const result = { score: 8123, tier: 'B', accuracy: 0.7, avgReactionMs: 290, avgPreAim: 0.75, bestStreak: 8, headshots: 5, hits: 20, shots: 28, rank: 1, isBest: true, best: 8123, name: 'ACE' };
  s = boothReduce(s, { type: 'RUN_END', now: 60000, result });
  assert.equal(s.screen, 'result');
  assert.equal(s.result.score, 8123);
  assert.equal(resultLeft(s, 60000), RESULT_HOLD_MS);
  assert.equal(resultLeft(s, 60000 + RESULT_HOLD_MS - 1), 1);

  s = boothReduce(s, { type: 'TICK', now: 60000 + RESULT_HOLD_MS - 1 });
  assert.equal(s.screen, 'result');
  s = boothReduce(s, { type: 'TICK', now: 60000 + RESULT_HOLD_MS });
  assert.equal(s.screen, 'attract', 'booth resets itself for the next fan');
  assert.equal(s.result, null);
});

test('play again from result goes back through the countdown', () => {
  let s = createBoothState({ now: 0 });
  s = boothReduce(s, { type: 'START', now: 0 });
  s = boothReduce(s, { type: 'NAME_SKIP', now: 1 });
  s = boothReduce(s, { type: 'TICK', now: 1 + COUNTDOWN_MS });
  s = boothReduce(s, { type: 'RUN_END', now: 30000, result: { score: 1 } });
  s = boothReduce(s, { type: 'PLAY_AGAIN', now: 31000 });
  assert.equal(s.screen, 'countdown');
  assert.equal(s.screenEnteredAt, 31000);
  assert.equal(s.name, 'YOU', 'keeps the player initials for a repeat run');
  assert.equal(s.result, null);
});

test('an abandoned initials screen returns to attract after NAME_IDLE_MS', () => {
  let s = createBoothState({ now: 0 });
  s = boothReduce(s, { type: 'START', now: 1000 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'a', now: 5000 });
  assert.equal(boothReduce(s, { type: 'TICK', now: 5000 + NAME_IDLE_MS - 1 }).screen, 'name', 'typing keeps it alive');
  const back = boothReduce(s, { type: 'TICK', now: 5000 + NAME_IDLE_MS });
  assert.equal(back.screen, 'attract');
  assert.equal(back.name, '');
});

test('events that do not belong to the current screen are ignored', () => {
  const s = createBoothState({ now: 0 });
  assert.equal(boothReduce(s, { type: 'TICK', now: 99999 }).screen, 'attract');
  assert.equal(boothReduce(s, { type: 'RUN_END', now: 1, result: {} }).screen, 'attract');
  assert.equal(boothReduce(s, { type: 'PLAY_AGAIN', now: 1 }).screen, 'attract');
  assert.equal(boothReduce(s, { type: 'NAME_CHAR', char: 'a', now: 1 }).name, '');
  assert.equal(boothReduce(s, null), s);
  assert.equal(boothReduce(s, {}), s);
});

test('abort returns to attract from anywhere', () => {
  let s = createBoothState({ now: 0 });
  s = boothReduce(s, { type: 'START', now: 0 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'a', now: 1 });
  s = boothReduce(s, { type: 'ABORT', now: 2 });
  assert.equal(s.screen, 'attract');
  assert.equal(s.name, '');
});

test('settings are validated (session length must be one of the booth choices)', () => {
  assert.deepEqual(sanitizeSettings(null), { sessionMs: SESSION_DEFAULT_MS, sound: true, reducedFlash: false });
  assert.equal(sanitizeSettings({ sessionMs: 12345 }).sessionMs, SESSION_DEFAULT_MS);
  for (const ms of SESSION_CHOICES_MS) assert.equal(sanitizeSettings({ sessionMs: ms }).sessionMs, ms);
  assert.equal(sanitizeSettings({ sound: 0 }).sound, true, 'only an explicit false mutes');
  assert.equal(sanitizeSettings({ sound: false }).sound, false);
  assert.equal(sanitizeSettings({ reducedFlash: true }).reducedFlash, true);

  let s = createBoothState({ now: 0 });
  s = boothReduce(s, { type: 'SET_SETTING', key: 'sessionMs', value: 30000 });
  s = boothReduce(s, { type: 'SET_SETTING', key: 'sound', value: false });
  s = boothReduce(s, { type: 'SET_SETTING', key: 'sessionMs', value: 999 });
  assert.equal(s.settings.sessionMs, 30000);
  assert.equal(s.settings.sound, false);
});

test('integration: a whole run flows from simulator to leaderboard to attract', () => {
  const storage = (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
  const lb = new Leaderboard({ storage });

  let s = createBoothState({ now: 0 });
  s = boothReduce(s, { type: 'START', now: 0 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'p', now: 10 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'r', now: 20 });
  s = boothReduce(s, { type: 'NAME_CHAR', char: 'o', now: 30 });
  assert.equal(s.name, 'PRO');
  s = boothReduce(s, { type: 'TICK', now: 30 + COUNTDOWN_MS });
  assert.equal(s.screen, 'play');

  const sim = simulateRun({ seed: 777, aimSigma: 35, reactionMs: 330, reactionJitterMs: 50 });
  const entry = buildEntry({
    name: s.name, at: '2026-12-27T04:00:00.000Z', id: 'run-test',
    stats: { ...sim, tier: sim.rank.tier, sessionMs: SESSION_DEFAULT_MS },
  });
  const added = lb.add(entry);
  assert.equal(added.rank, 1);
  assert.equal(added.isBest, true);

  s = boothReduce(s, { type: 'RUN_END', now: 30 + COUNTDOWN_MS + SESSION_DEFAULT_MS, result: { ...sim, rank: added.rank, isBest: added.isBest, best: added.best, name: s.name } });
  assert.equal(s.screen, 'result');
  assert.ok(s.result.score > 0);
  const end = 30 + COUNTDOWN_MS + SESSION_DEFAULT_MS;
  s = boothReduce(s, { type: 'TICK', now: end + RESULT_HOLD_MS });
  assert.equal(s.screen, 'attract');
  assert.equal(lb.best().name, 'PRO');
  assert.equal(lb.best().score, sim.score);
});
