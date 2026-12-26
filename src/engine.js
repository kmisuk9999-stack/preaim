// PREAIM — engine.js
// Pure game logic. No DOM, no timers, no browser APIs: importable from Node tests.
// (c) 2026. MIT License.

export const W = 1280;
export const H = 720;
export const PILLAR_XS = Object.freeze([260, 500, 780, 1020]);
export const PILLAR_W = 120;
export const PILLAR_TOP = 322;
export const FLOOR_Y = 600;
export const HEAD_Y = 352;
export const PEEK_OFFSET = 78; // head x offset from pillar centre when peeking out

export const SESSION_DEFAULT_MS = 60000;
export const SESSION_CHOICES_MS = Object.freeze([30000, 45000, 60000, 90000]);
export const COUNTDOWN_MS = 3000;
export const RESULT_HOLD_MS = 15000;
export const NAME_MAX = 3;

export const FIRST_TELEGRAPH_MS = 800;
export const LAST_WAVE_GRACE_MS = 1400;

/** Four escalating levels of a session. Each level lasts sessionMs / 4. */
export const LEVELS = Object.freeze([
  Object.freeze({
    id: 1, name: 'SINGLE', hint: 'ONE PEEK · WIDE WINDOW', radius: 34, telegraphMs: 950, peekMs: 1100, gapMs: 380,
    kinds: Object.freeze([['single', 1]]),
  }),
  Object.freeze({
    id: 2, name: 'QUICK', hint: 'FASTER PEEK · SMALLER HEAD', radius: 29, telegraphMs: 720, peekMs: 820, gapMs: 330,
    kinds: Object.freeze([['single', 1]]),
  }),
  Object.freeze({
    id: 3, name: 'DOUBLE', hint: 'TWO PEEKS · TWO SHOTS', radius: 29, telegraphMs: 780, peekMs: 1150, gapMs: 480,
    kinds: Object.freeze([['double', 1]]),
  }),
  Object.freeze({
    id: 4, name: 'SWING', hint: 'SWING · DOUBLE · SINGLE', radius: 27, telegraphMs: 600, peekMs: 950, gapMs: 330,
    kinds: Object.freeze([['single', 0.34], ['swing', 0.33], ['double', 0.33]]),
  }),
]);

// ---------------------------------------------------------------------------
// Deterministic RNG
// ---------------------------------------------------------------------------

export function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal via Box-Muller. */
export function gaussian(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function clamp01(v) {
  return clamp(v, 0, 1);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// ---------------------------------------------------------------------------
// Session structure
// ---------------------------------------------------------------------------

export function levelForTime(elapsedMs, sessionMs = SESSION_DEFAULT_MS) {
  const seg = sessionMs / LEVELS.length;
  const idx = Math.floor(elapsedMs / seg);
  return clamp(idx + 1, 1, LEVELS.length);
}

export function levelConfig(level) {
  return LEVELS[clamp(level, 1, LEVELS.length) - 1];
}

function weightedKind(rng, kinds) {
  let r = rng();
  for (const [kind, weight] of kinds) {
    r -= weight;
    if (r <= 0) return kind;
  }
  return kinds[kinds.length - 1][0];
}

function pickSlots(rng, count) {
  const pool = [0, 1, 2, 3];
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const j = Math.floor(rng() * pool.length);
    out.push(pool.splice(j, 1)[0]);
  }
  return out;
}

/** Where a target's head centre sits (static targets). */
export function targetHomeX(slotIndex, side, radius) {
  const px = PILLAR_XS[clamp(slotIndex, 0, PILLAR_XS.length - 1)];
  const reach = PILLAR_W / 2 + PEEK_OFFSET - 46 + (34 - radius) * 0.4;
  return clamp(px + side * reach, radius + 26, W - radius - 26);
}

/**
 * Build a wave: a telegraph time, then peek window [revealAt, hideAt], then
 * one or two targets. `swing` targets travel from x0 to x1 across the peek.
 */
export function buildWave(rng, cfg, telegraphAt, level, sessionMs) {
  const kind = weightedKind(rng, cfg.kinds);
  const slots = pickSlots(rng, kind === 'double' ? 2 : 1);
  slots.sort((a, b) => a - b);
  const targets = slots.map((slot, i) => {
    const side = rng() < 0.5 ? -1 : 1;
    const x0 = targetHomeX(slot, side, cfg.radius);
    if (kind === 'swing') {
      const dir = slot >= PILLAR_XS.length / 2 ? -1 : 1;
      const span = 250;
      const x1 = clamp(x0 + dir * span, cfg.radius + 26, W - cfg.radius - 26);
      return {
        id: `${level}-${telegramId(telegraphAt)}-${i}`,
        slot, side, x0, x1, y: HEAD_Y, radius: cfg.radius, headRadius: cfg.radius * 0.45,
      };
    }
    return {
      id: `${level}-${telegramId(telegraphAt)}-${i}`,
      slot, side, x0, x1: x0, y: HEAD_Y, radius: cfg.radius, headRadius: cfg.radius * 0.45,
    };
  });
  return {
    level,
    kind,
    telegraphAt,
    revealAt: telegraphAt + cfg.telegraphMs,
    hideAt: telegraphAt + cfg.telegraphMs + cfg.peekMs,
    peekMs: cfg.peekMs,
    telegraphMs: cfg.telegraphMs,
    targets,
    sessionMs,
  };
}

function telegramId(ms) {
  return Math.round(ms);
}

/** Target centre at time t (ms on the session clock). */
export function targetPositionAt(wave, target, t) {
  if (wave.kind !== 'swing') return { x: target.x0, y: target.y };
  const u = clamp01((t - wave.revealAt) / wave.peekMs);
  return { x: lerp(target.x0, target.x1, u), y: target.y };
}

/** Wave visible state at time t: 'idle' | 'telegraph' | 'peek' | 'done'. */
export function wavePhaseAt(wave, t) {
  if (t < wave.telegraphAt) return 'idle';
  if (t < wave.revealAt) return 'telegraph';
  if (t < wave.hideAt) return 'peek';
  return 'done';
}

/**
 * Live pre-aim feedback during a telegraph: is the crosshair already resting
 * on a target's peek spot? The lock uses the same radius as the hit test, so
 * "LOCKED" means the pre-aim snapshot will land inside the head circle.
 */
export function preAimLock(wave, crosshair, t, hitIds = null) {
  const miss = { locked: false, index: -1, dist: Infinity };
  if (!wave || !crosshair) return miss;
  if (wavePhaseAt(wave, t) !== 'telegraph') return miss;
  let best = miss;
  for (let i = 0; i < wave.targets.length; i += 1) {
    const tgt = wave.targets[i];
    if (hitIds && hitIds.has(tgt.id)) continue;
    const d = Math.hypot(crosshair.x - tgt.x0, crosshair.y - tgt.y);
    if (d < best.dist) best = { locked: d <= tgt.radius, index: i, dist: d };
  }
  return best;
}

/** Full deterministic schedule for a session. */
export function createWaves({ seed = 1, sessionMs = SESSION_DEFAULT_MS, firstTelegraphMs = FIRST_TELEGRAPH_MS } = {}) {
  const rng = mulberry32(seed);
  const waves = [];
  let t = firstTelegraphMs;
  while (t < sessionMs - LAST_WAVE_GRACE_MS) {
    const level = levelForTime(t, sessionMs);
    const cfg = levelConfig(level);
    const wave = buildWave(rng, cfg, t, level, sessionMs);
    if (wave.hideAt > sessionMs) break;
    waves.push(wave);
    t = wave.hideAt + cfg.gapMs;
  }
  return waves;
}

export function countTargets(waves) {
  return waves.reduce((n, w) => n + w.targets.length, 0);
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

/** Consecutive-hit multiplier: 1 hit = 1.00, then +0.25 per hit, capped at 2.00. */
export function comboMultiplier(streak) {
  const table = [1, 1.25, 1.5, 1.75, 2];
  return table[clamp(streak - 1, 0, table.length - 1)];
}

/**
 * Score one shot. Returns null if the click missed the target radius.
 * - distAtReveal : px between crosshair and target centre when the peek began
 * - distAtClick  : px between crosshair and target centre at the click
 * - reactionMs   : ms between reveal and click
 * - streak       : consecutive hits INCLUDING this one (>= 1)
 */
export function scoreHit({ distAtReveal, distAtClick, radius, reactionMs, peekMs, streak }) {
  if (!(distAtClick <= radius)) return null;
  const preAimWindow = radius * 6; // 0 px -> 1.0, 6r -> 0
  const preAim = clamp01(1 - distAtReveal / preAimWindow);
  const reaction = clamp01(1 - (reactionMs - 150) / Math.max(1, peekMs - 150));
  const headshot = distAtClick <= radius * 0.45;
  const mult = comboMultiplier(streak);
  const points = Math.round((100 + 100 * preAim + 100 * reaction + (headshot ? 50 : 0)) * mult);
  return { points, preAim, reaction, headshot, multiplier: mult };
}

export const RANKS = Object.freeze([
  Object.freeze({ tier: 'S', label: 'APEX', min: 12000 }),
  Object.freeze({ tier: 'A', label: 'VANGUARD', min: 6000 }),
  Object.freeze({ tier: 'B', label: 'DUELIST', min: 2200 }),
  Object.freeze({ tier: 'C', label: 'ROOKIE', min: 800 }),
  Object.freeze({ tier: 'D', label: 'RECRUIT', min: 0 }),
]);

export function rankFor(score) {
  for (const r of RANKS) {
    if (score >= r.min) return r;
  }
  return RANKS[RANKS.length - 1];
}

export function accuracy(hits, shots) {
  if (shots <= 0) return 0;
  return clamp01(hits / shots);
}

export function mean(list) {
  if (!list || list.length === 0) return null;
  let s = 0;
  for (const v of list) s += v;
  return s / list.length;
}

// ---------------------------------------------------------------------------
// Names, formatting
// ---------------------------------------------------------------------------

/** 3-character arcade initials: A–Z, 0–9 only, upper-case. */
export function sanitizeName(raw, max = NAME_MAX) {
  const cleaned = String(raw == null ? '' : raw)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, max);
  return cleaned || 'YOU';
}

export function formatMs(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  return `${Math.round(ms)} ms`;
}

export function formatPct(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${Math.round(v * 100)}%`;
}

export function formatScore(n) {
  const v = Math.max(0, Math.round(n || 0));
  return v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Deterministic bot simulation (balance calibration + tests, not used at runtime)
// ---------------------------------------------------------------------------

/**
 * Simulate a run for a synthetic player.
 * aimSigma: px std-dev of where the crosshair sits on the target at reveal
 * reactionMs / reactionJitterMs: click timing
 * headBias: chance the click lands inside the head radius when aimed well
 * earlyChance: chance to pre-fire on the telegraph (0..1)
 */
export function simulateRun({
  seed = 7,
  sessionMs = SESSION_DEFAULT_MS,
  aimSigma = 55,
  reactionMs = 420,
  reactionJitterMs = 70,
  earlyChance = 0,
} = {}) {
  const waves = createWaves({ seed, sessionMs });
  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  let score = 0;
  let hits = 0;
  let shots = 0;
  let streak = 0;
  let bestStreak = 0;
  let escaped = 0;
  let early = 0;
  const reactions = [];
  const preAims = [];
  let headshots = 0;

  for (const wave of waves) {
    if (rng() < earlyChance) {
      shots += 1;
      early += 1;
      streak = 0;
    }
    const hitIds = new Set();
    for (const target of wave.targets) {
      // pre-aim error at the moment the peek begins
      const errX = gaussian(rng) * aimSigma;
      const errY = gaussian(rng) * aimSigma * 0.6;
      const crossX = target.x0 + errX;
      const crossY = target.y + errY;
      const distAtReveal = Math.hypot(errX, errY);

      const rt = clamp(reactionMs + gaussian(rng) * reactionJitterMs, 120, wave.peekMs + 400);
      if (rt >= wave.peekMs) {
        escaped += 1;
        streak = 0;
        continue;
      }
      const pos = targetPositionAt(wave, target, wave.revealAt + rt);
      // small extra hand jitter between reveal and click; on a swing the
      // player also has to track, so we model partial tracking lag.
      let clickX = crossX + gaussian(rng) * (aimSigma * 0.18);
      const clickY = crossY + gaussian(rng) * (aimSigma * 0.12);
      if (wave.kind === 'swing') {
        clickX = crossX + (pos.x - crossX) * 0.72 + gaussian(rng) * (aimSigma * 0.25);
      }
      const distAtClick = Math.hypot(clickX - pos.x, clickY - pos.y);
      streak += 1;
      const res = scoreHit({
        distAtReveal, distAtClick, radius: target.radius, reactionMs: rt, peekMs: wave.peekMs, streak,
      });
      shots += 1;
      if (res) {
        hits += 1;
        bestStreak = Math.max(bestStreak, streak);
        score += res.points;
        reactions.push(rt);
        preAims.push(res.preAim);
        if (res.headshot) headshots += 1;
        hitIds.add(target.id);
      } else {
        streak = 0;
      }
    }
  }
  return {
    seed, sessionMs, score, hits, shots, escaped, early, bestStreak, headshots,
    accuracy: accuracy(hits, shots),
    avgReactionMs: mean(reactions),
    avgPreAim: mean(preAims),
    rank: rankFor(score),
  };
}
