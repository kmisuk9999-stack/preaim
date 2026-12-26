// PREAIM — engine.test.mjs
// Run: node --test prototype/tests/

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  W, H, PILLAR_XS, HEAD_Y, LEVELS, RANKS,
  SESSION_DEFAULT_MS,
  mulberry32, gaussian, clamp, clamp01, lerp,
  levelForTime, levelConfig, targetHomeX, buildWave, targetPositionAt, wavePhaseAt, preAimLock,
  createWaves, countTargets, comboMultiplier, scoreHit, rankFor, accuracy, mean,
  sanitizeName, formatMs, formatPct, formatScore, formatClock, simulateRun,
} from '../src/engine.js';

test('rng: mulberry32 is deterministic and stays in [0,1)', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const c = mulberry32(43);
  const seqA = Array.from({ length: 20 }, () => a());
  const seqB = Array.from({ length: 20 }, () => b());
  const seqC = Array.from({ length: 20 }, () => c());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  for (const v of seqA) assert.ok(v >= 0 && v < 1);
  // a zero seed must not lock the generator
  const z = mulberry32(0);
  assert.notEqual(z(), 0);
});

test('rng: gaussian is finite and roughly centred', () => {
  const rng = mulberry32(7);
  const xs = Array.from({ length: 4000 }, () => gaussian(rng));
  for (const x of xs) assert.ok(Number.isFinite(x));
  const m = xs.reduce((s, v) => s + v, 0) / xs.length;
  assert.ok(Math.abs(m) < 0.08, `mean ${m}`);
});

test('helpers: clamp / clamp01 / lerp', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(clamp01(1.7), 1);
  assert.equal(clamp01(-0.2), 0);
  assert.equal(lerp(10, 20, 0.25), 12.5);
});

test('levels: 4 levels, session split into quarters', () => {
  assert.equal(LEVELS.length, 4);
  const S = 60000;
  assert.equal(levelForTime(0, S), 1);
  assert.equal(levelForTime(14999, S), 1);
  assert.equal(levelForTime(15000, S), 2);
  assert.equal(levelForTime(29999, S), 2);
  assert.equal(levelForTime(30000, S), 3);
  assert.equal(levelForTime(45000, S), 4);
  assert.equal(levelForTime(59999, S), 4);
  // works for other session lengths too
  assert.equal(levelForTime(7499, 30000), 1);
  assert.equal(levelForTime(7500, 30000), 2);
  assert.equal(LEVELS.map((l) => l.name).join(',') === 'SINGLE,QUICK,DOUBLE,SWING', true);
  assert.equal(LEVELS.every((l) => typeof l.hint === 'string' && l.hint.length > 0), true, 'every level has a banner hint');
  // difficulty is monotonic in the peek window
  assert.ok(LEVELS[0].peekMs > LEVELS[1].peekMs);
  assert.ok(LEVELS[1].telegraphMs > LEVELS[3].telegraphMs);
  assert.ok(LEVELS[0].radius > LEVELS[3].radius);
  assert.equal(levelConfig(99).id, 4);
  assert.equal(levelConfig(0).id, 1);
});

test('targets: home position stays on screen and alternates sides of the pillar', () => {
  for (let slot = 0; slot < PILLAR_XS.length; slot += 1) {
    for (const side of [-1, 1]) {
      for (const r of [27, 29, 34]) {
        const x = targetHomeX(slot, side, r);
        assert.ok(x >= r + 26 && x <= W - r - 26, `x=${x}`);
        assert.ok(Math.sign(x - PILLAR_XS[slot]) === side);
      }
    }
  }
});

test('waves: schedule is deterministic for a seed and differs across seeds', () => {
  const a = createWaves({ seed: 12345 });
  const b = createWaves({ seed: 12345 });
  const c = createWaves({ seed: 999 });
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  assert.notDeepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(c)));
});

test('waves: every wave is inside the session, ordered, and respects level configs', () => {
  for (const seed of [1, 2, 3, 77, 2027, 99991]) {
    for (const sessionMs of [30000, 45000, 60000, 90000]) {
      const waves = createWaves({ seed, sessionMs });
      assert.ok(waves.length > 8, `waves ${waves.length}`);
      let prevHide = -1;
      for (const w of waves) {
        assert.ok(w.telegraphAt >= 0);
        assert.ok(w.revealAt === w.telegraphAt + w.telegraphMs);
        assert.ok(w.hideAt === w.revealAt + w.peekMs);
        assert.ok(w.hideAt <= sessionMs, `hideAt ${w.hideAt} > ${sessionMs}`);
        assert.ok(w.telegraphAt > prevHide, 'waves must not overlap');
        prevHide = w.hideAt;
        const cfg = levelConfig(w.level);
        assert.ok(cfg.kinds.some(([k]) => k === w.kind), `kind ${w.kind} not in level ${w.level}`);
        assert.equal(w.targets.length, w.kind === 'double' ? 2 : 1);
        if (w.kind === 'double') assert.notEqual(w.targets[0].slot, w.targets[1].slot);
        for (const t of w.targets) {
          assert.equal(t.radius, cfg.radius);
          assert.ok(t.headRadius < t.radius);
          assert.ok(t.x0 >= 0 && t.x0 <= W);
          assert.ok(t.x1 >= 0 && t.x1 <= W);
          assert.equal(t.y, HEAD_Y);
          if (w.kind === 'swing') assert.notEqual(t.x0, t.x1);
          else assert.equal(t.x0, t.x1);
        }
      }
    }
  }
});

test('waves: target count and level mix look like a real 60 s run', () => {
  const waves = createWaves({ seed: 2027, sessionMs: SESSION_DEFAULT_MS });
  const n = countTargets(waves);
  assert.ok(n >= 28 && n <= 48, `targets ${n}`);
  const byLevel = [1, 2, 3, 4].map((lv) => waves.filter((w) => w.level === lv).length);
  for (const c of byLevel) assert.ok(c >= 4, `levels ${byLevel}`);
  assert.equal(byLevel.reduce((a, b) => a + b, 0), waves.length);
  // level 3 is all DOUBLE
  assert.ok(waves.filter((w) => w.level === 3).every((w) => w.kind === 'double'));
  // level 4 mixes all three kinds across seeds
  const kinds = new Set();
  for (let s = 1; s <= 40; s += 1) {
    for (const w of createWaves({ seed: s, sessionMs: SESSION_DEFAULT_MS })) {
      if (w.level === 4) kinds.add(w.kind);
    }
  }
  assert.deepEqual([...kinds].sort(), ['double', 'single', 'swing']);
});

test('waves: shorter sessions are still valid and scaled', () => {
  for (const sessionMs of [30000, 45000, 90000]) {
    const n = countTargets(createWaves({ seed: 5, sessionMs }));
    assert.ok(n > 10);
  }
  const short = countTargets(createWaves({ seed: 5, sessionMs: 30000 }));
  const long = countTargets(createWaves({ seed: 5, sessionMs: 90000 }));
  assert.ok(long > short);
});

test('wave phase and target motion', () => {
  const rng = mulberry32(11);
  let swing = null;
  for (let i = 0; i < 300 && !swing; i += 1) {
    const w = buildWave(rng, LEVELS[3], 1000, 4, 60000);
    if (w.kind === 'swing') swing = w;
  }
  assert.ok(swing, 'expected a swing wave');
  const w = swing;
  assert.equal(wavePhaseAt(w, w.telegraphAt - 1), 'idle');
  assert.equal(wavePhaseAt(w, w.telegraphAt), 'telegraph');
  assert.equal(wavePhaseAt(w, w.revealAt - 1), 'telegraph');
  assert.equal(wavePhaseAt(w, w.revealAt), 'peek');
  assert.equal(wavePhaseAt(w, w.hideAt - 1), 'peek');
  assert.equal(wavePhaseAt(w, w.hideAt), 'done');

  const t = w.targets[0];
  assert.equal(targetPositionAt(w, t, w.revealAt).x, t.x0);
  assert.equal(targetPositionAt(w, t, w.hideAt).x, t.x1);
  const mid = targetPositionAt(w, t, w.revealAt + w.peekMs / 2).x;
  assert.ok(Math.abs(mid - (t.x0 + t.x1) / 2) < 1e-9);
  assert.ok(targetPositionAt(w, t, w.revealAt - 500).x === t.x0, 'clamped before reveal');
  assert.ok(targetPositionAt(w, t, w.hideAt + 500).x === t.x1, 'clamped after hide');
});

test('combo multiplier ladder', () => {
  assert.equal(comboMultiplier(1), 1);
  assert.equal(comboMultiplier(2), 1.25);
  assert.equal(comboMultiplier(3), 1.5);
  assert.equal(comboMultiplier(4), 1.75);
  assert.equal(comboMultiplier(5), 2);
  assert.equal(comboMultiplier(50), 2);
  assert.equal(comboMultiplier(0), 1);
});

test('scoreHit: misses outside the radius, reward inside it', () => {
  assert.equal(scoreHit({ distAtReveal: 0, distAtClick: 35, radius: 34, reactionMs: 200, peekMs: 1000, streak: 1 }), null);
  const perfect = scoreHit({ distAtReveal: 0, distAtClick: 0, radius: 34, reactionMs: 150, peekMs: 1000, streak: 1 });
  assert.equal(perfect.preAim, 1);
  assert.equal(perfect.reaction, 1);
  assert.equal(perfect.headshot, true);
  assert.equal(perfect.points, 100 + 100 + 100 + 50);
  assert.equal(perfect.multiplier, 1);

  const body = scoreHit({ distAtReveal: 0, distAtClick: 30, radius: 34, reactionMs: 150, peekMs: 1000, streak: 1 });
  assert.equal(body.headshot, false);
  assert.equal(body.points, 100 + 100 + 100);

  const late = scoreHit({ distAtReveal: 0, distAtClick: 0, radius: 34, reactionMs: 1000, peekMs: 1000, streak: 1 });
  assert.equal(late.reaction, 0);
  assert.equal(late.points, 100 + 100 + 0 + 50);

  const noAim = scoreHit({ distAtReveal: 34 * 6, distAtClick: 0, radius: 34, reactionMs: 150, peekMs: 1000, streak: 1 });
  assert.equal(noAim.preAim, 0);
  assert.equal(noAim.points, 100 + 0 + 100 + 50);

  const farAim = scoreHit({ distAtReveal: 999, distAtClick: 0, radius: 34, reactionMs: 150, peekMs: 1000, streak: 1 });
  assert.equal(farAim.preAim, 0, 'pre-aim clamps at zero');

  const streak5 = scoreHit({ distAtReveal: 0, distAtClick: 0, radius: 34, reactionMs: 150, peekMs: 1000, streak: 5 });
  assert.equal(streak5.multiplier, 2);
  assert.equal(streak5.points, 350 * 2);

  // headshot boundary is 45% of the radius
  const edgeHead = scoreHit({ distAtReveal: 0, distAtClick: 0.45 * 34, radius: 34, reactionMs: 150, peekMs: 1000, streak: 1 });
  const edgeBody = scoreHit({ distAtReveal: 0, distAtClick: 0.46 * 34, radius: 34, reactionMs: 150, peekMs: 1000, streak: 1 });
  assert.equal(edgeHead.headshot, true);
  assert.equal(edgeBody.headshot, false);
  // points are always integers
  for (let i = 0; i < 50; i += 1) {
    const r = scoreHit({ distAtReveal: i * 3, distAtClick: i * 0.5, radius: 34, reactionMs: 150 + i * 10, peekMs: 1000, streak: 1 + (i % 5) });
    if (r) assert.equal(Number.isInteger(r.points), true);
  }
});

test('ranks are ordered and cover every score', () => {
  assert.deepEqual(RANKS.map((r) => r.tier), ['S', 'A', 'B', 'C', 'D']);
  for (let i = 1; i < RANKS.length; i += 1) assert.ok(RANKS[i - 1].min > RANKS[i].min);
  assert.equal(rankFor(0).tier, 'D');
  assert.equal(rankFor(799).tier, 'D');
  assert.equal(rankFor(800).tier, 'C');
  assert.equal(rankFor(2199).tier, 'C');
  assert.equal(rankFor(2200).tier, 'B');
  assert.equal(rankFor(6000).tier, 'A');
  assert.equal(rankFor(11999).tier, 'A');
  assert.equal(rankFor(12000).tier, 'S');
  assert.equal(rankFor(999999).tier, 'S');
  assert.equal(rankFor(-5).tier, 'D');
});

test('accuracy / mean edge cases', () => {
  assert.equal(accuracy(0, 0), 0);
  assert.equal(accuracy(3, 4), 0.75);
  assert.equal(accuracy(5, 4), 1);
  assert.equal(mean([]), null);
  assert.equal(mean([10, 20, 30]), 20);
});

test('names and formatting', () => {
  assert.equal(sanitizeName('abc'), 'ABC');
  assert.equal(sanitizeName('a-b c!'), 'ABC');
  assert.equal(sanitizeName('abcdef'), 'ABC');
  assert.equal(sanitizeName(''), 'YOU');
  assert.equal(sanitizeName(null), 'YOU');
  assert.equal(sanitizeName('7x'), '7X');
  assert.equal(formatMs(undefined), '—');
  assert.equal(formatMs(123.6), '124 ms');
  assert.equal(formatPct(0.734), '73%');
  assert.equal(formatPct(null), '—');
  assert.equal(formatScore(0), '0');
  assert.equal(formatScore(1234567), '1,234,567');
  assert.equal(formatScore(999), '999');
  assert.equal(formatClock(60000), '1:00');
  assert.equal(formatClock(59900), '1:00');
  assert.equal(formatClock(59000), '0:59');
  assert.equal(formatClock(0), '0:00');
});

test('simulation: stronger players score more, deterministically', () => {
  const expert = simulateRun({ seed: 2027, aimSigma: 16, reactionMs: 260, reactionJitterMs: 30 });
  const average = simulateRun({ seed: 2027, aimSigma: 42, reactionMs: 410, reactionJitterMs: 60 });
  const rookie = simulateRun({ seed: 2027, aimSigma: 70, reactionMs: 560, reactionJitterMs: 90 });

  assert.ok(expert.score > average.score, `${expert.score} vs ${average.score}`);
  assert.ok(average.score > rookie.score, `${average.score} vs ${rookie.score}`);
  assert.ok(expert.accuracy > rookie.accuracy);
  assert.ok(expert.avgReactionMs < rookie.avgReactionMs);
  assert.ok(expert.avgPreAim > rookie.avgPreAim);
  assert.ok(expert.bestStreak >= average.bestStreak);
  assert.equal(expert.hits + expert.escaped > 0, true);
  assert.ok(expert.hits <= countTargets(createWaves({ seed: 2027 })));

  const again = simulateRun({ seed: 2027, aimSigma: 16, reactionMs: 260, reactionJitterMs: 30 });
  assert.deepEqual(again, expert);

  // The tier ladder separates the skill bands (calibration guard).
  assert.equal(expert.rank.tier, 'S');
  assert.ok(['B', 'C'].includes(average.rank.tier), `avg tier ${average.rank.tier} (${average.score})`);
  assert.ok(['C', 'D'].includes(rookie.rank.tier), `rookie tier ${rookie.rank.tier} (${rookie.score})`);
});

test('simulation: pre-firing and slow reaction are punished', () => {
  const clean = simulateRun({ seed: 3, aimSigma: 40, reactionMs: 360, reactionJitterMs: 50, earlyChance: 0 });
  const prefire = simulateRun({ seed: 3, aimSigma: 40, reactionMs: 360, reactionJitterMs: 50, earlyChance: 0.35 });
  assert.ok(prefire.early > 0);
  assert.ok(prefire.score < clean.score);
  assert.ok(prefire.bestStreak <= clean.bestStreak);

  const slow = simulateRun({ seed: 3, aimSigma: 40, reactionMs: 980, reactionJitterMs: 60, earlyChance: 0 });
  assert.ok(slow.escaped > clean.escaped);
  assert.ok(slow.score < clean.score);
});

test('preAimLock: locks only during a telegraph when the crosshair is inside the kill radius', () => {
  const w = createWaves({ seed: 2027 })[0];
  const tgt = w.targets[0];
  const on = { x: tgt.x0, y: tgt.y };
  assert.equal(preAimLock(w, on, w.telegraphAt - 1).locked, false, 'idle: no lock');
  assert.equal(preAimLock(w, on, w.revealAt).locked, false, 'peek: no lock');
  const locked = preAimLock(w, on, w.telegraphAt + 10);
  assert.equal(locked.locked, true);
  assert.equal(locked.index, 0);
  assert.equal(preAimLock(w, { x: tgt.x0 + tgt.radius + 1, y: tgt.y }, w.telegraphAt + 10).locked, false);
  assert.equal(preAimLock(w, { x: tgt.x0 + tgt.radius, y: tgt.y }, w.telegraphAt + 10).locked, true, 'radius edge locks');
  assert.equal(preAimLock(w, null, w.telegraphAt + 10).locked, false);

  let dbl = null;
  for (let s = 1; s < 200 && !dbl; s += 1) {
    dbl = createWaves({ seed: s }).find((wv) => wv.kind === 'double');
  }
  assert.ok(dbl, 'expected a double wave');
  const b = dbl.targets[1];
  const nearB = preAimLock(dbl, { x: b.x0, y: b.y }, dbl.telegraphAt + 5);
  assert.equal(nearB.locked, true);
  assert.equal(nearB.index, 1, 'reports the nearest target');
  const hitSet = new Set([b.id]);
  assert.equal(preAimLock(dbl, { x: b.x0, y: b.y }, dbl.telegraphAt + 5, hitSet).locked, false, 'hit targets cannot lock');
});

test('no wave lets a player shoot before the peek begins', () => {
  const waves = createWaves({ seed: 4 });
  for (const w of waves) {
    assert.ok(w.revealAt > w.telegraphAt, 'telegraph window must exist');
    assert.ok(w.hideAt > w.revealAt);
  }
});
