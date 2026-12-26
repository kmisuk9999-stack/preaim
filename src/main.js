// PREAIM — main.js
// Kiosk app: wires the booth state machine, the game loop, pointer input, the
// leaderboard and the second-screen broadcast. Browser-only.

import {
  W, H, PILLAR_XS, HEAD_Y,
  SESSION_CHOICES_MS, COUNTDOWN_MS, RESULT_HOLD_MS, NAME_MAX,
  createWaves, levelForTime, levelConfig, targetPositionAt, wavePhaseAt, preAimLock,
  scoreHit, comboMultiplier, rankFor, accuracy, mean,
  formatScore, formatMs, formatPct, formatClock, sanitizeName,
} from './engine.js';
import { Leaderboard, LEADERBOARD_KEY, buildEntry } from './leaderboard.js';
import {
  createBoothState, boothReduce, countdownNumber, resultLeft, defaultSettings, sanitizeSettings,
} from './booth.js';
import { setSoundEnabled, unlockAudio, sfx } from './audio.js';
import {
  drawBackground, drawPillars, drawTelegraph, drawTarget, drawCrosshair,
  drawPopups, drawParticles, drawHitMarker, drawHud, drawIdleDemo, drawVignette, COLORS,
  drawBursts, drawMuzzleFlash, drawLevelBanner,
} from './render.js';

const SETTINGS_KEY = 'preaim.settings.v1';
const CHANNEL_NAME = 'preaim-booth-v1';
const params = new URLSearchParams(location.search);
const DEV = params.get('dev') === '1';

const $ = (sel) => document.querySelector(sel);
const el = {
  app: $('#app'),
  canvas: $('#stage'),
  attract: $('#screen-attract'),
  name: $('#screen-name'),
  countdown: $('#screen-countdown'),
  result: $('#screen-result'),
  operator: $('#operator'),
  operatorBtn: $('#operator-btn'),
  attractBest: $('#attract-best'),
  attractMeta: $('#attract-meta'),
  nameSlots: [...document.querySelectorAll('.name-slot')],
  keypad: $('#keypad'),
  countdownNum: $('#countdown-num'),
  resultScore: $('#result-score'),
  resultTier: $('#result-tier'),
  resultRankLine: $('#result-rank-line'),
  resultNewBest: $('#result-newbest'),
  resultStats: $('#result-stats'),
  resultAuto: $('#result-auto'),
  playAgainBtn: $('#play-again'),
  soundBtn: $('#sound-btn'),
};

const ctx = el.canvas.getContext('2d');

// ---------------------------------------------------------------------------
// Persistent settings + leaderboard
// ---------------------------------------------------------------------------

function localStore() {
  try {
    if (window.localStorage) return window.localStorage;
  } catch {
    // fall through
  }
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

const storage = localStore();
const leaderboard = new Leaderboard({ storage, key: LEADERBOARD_KEY });

function loadSettings() {
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    return sanitizeSettings(raw ? JSON.parse(raw) : defaultSettings());
  } catch {
    return defaultSettings();
  }
}

function saveSettings(s) {
  try { storage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

let settings = loadSettings();
setSoundEnabled(settings.sound);
el.soundBtn.classList.toggle('muted', !settings.sound);

// ---------------------------------------------------------------------------
// Booth state + timers
// ---------------------------------------------------------------------------

const perfNow = () => performance.now();
let booth = createBoothState({ now: perfNow(), settings });

// ---------------------------------------------------------------------------
// Broadcast to the booth display (offline: same machine, BroadcastChannel)
// ---------------------------------------------------------------------------

let channel = null;
try {
  if ('BroadcastChannel' in window) {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage({ type: 'hello' });
  }
} catch { channel = null; }

function broadcast(msg) {
  if (!channel) return;
  try { channel.postMessage(msg); } catch { /* ignore */ }
}

function broadcastLeaderboard() {
  broadcast({
    type: 'leaderboard',
    entries: leaderboard.top(10),
    total: leaderboard.size(),
    at: new Date().toISOString(),
  });
}

if (channel) {
  channel.onmessage = (ev) => {
    const msg = ev.data || {};
    if (msg.type === 'hello') {
      // The display screen just opened (or reloaded): resend everything.
      broadcastLeaderboard();
      broadcast({ type: 'settings', ...booth.settings });
      if (game && booth.screen === 'play') {
        broadcast({
          type: 'live', active: true, name: booth.name || 'YOU', score: game.score,
          timeLeftMs: Math.max(0, game.sessionMs - game.elapsed), sessionMs: game.sessionMs,
          level: levelForTime(game.elapsed, game.sessionMs),
        });
      }
    }
  };
}

broadcastLeaderboard();

// ---------------------------------------------------------------------------
// Game runtime
// ---------------------------------------------------------------------------

let game = null;
let devSeed = null;
let crosshair = { x: W / 2, y: HEAD_Y };
let lastPointer = perfNow();
let lastLivePost = 0;
let recoil = 0;
let flash = 0;
let frameShake = 0;
let prevScreen = null;
let screenShownAt = perfNow();
let countBeepsPlayed = 0;

function newGame(seed) {
  const sessionMs = booth.settings.sessionMs;
  const waves = createWaves({ seed, sessionMs });
  return {
    seed,
    sessionMs,
    waves,
    startedAt: perfNow(),
    elapsed: 0,
    waveIndex: -1,
    phase: 'idle',
    revealCross: { x: W / 2, y: HEAD_Y },
    hitIds: new Set(),
    escapedWaves: new Set(),
    score: 0,
    streak: 0,
    bestStreak: 0,
    shots: 0,
    hits: 0,
    headshots: 0,
    early: 0,
    escaped: 0,
    reactions: [],
    preAims: [],
    popups: [],
    particles: [],
    hitMarkers: [],
    bursts: [],
    level: 1,
    levelBanner: null,
    lockWave: -1,
    lockIndex: -1,
    punch: 0,
    lastTickSec: -1,
    lastReactionMs: null,
    ended: false,
  };
}

function currentWave(g) {
  if (!g) return null;
  const t = g.elapsed;
  for (let i = 0; i < g.waves.length; i += 1) {
    const w = g.waves[i];
    if (t >= w.telegraphAt && t < w.hideAt) return { wave: w, index: i };
  }
  return null;
}

function addPopup(g, x, y, text, color, big = false, ttl = 900) {
  g.popups.push({ x, y, text, color, big, born: perfNow(), ttl });
  if (g.popups.length > 40) g.popups.shift();
}

function addParticles(g, x, y, color, count = 12) {
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const sp = 120 + Math.random() * 420;
    g.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120,
      color, size: 1.6 + Math.random() * 2.6, born: perfNow(), ttl: 320 + Math.random() * 220,
    });
  }
  if (g.particles.length > 160) g.particles.splice(0, g.particles.length - 160);
}

function phaseFor(g, wave) {
  return wavePhaseAt(wave, g.elapsed);
}

/** Advance wave transitions: telegraph sounds, reveal snapshot, escapes. */
function updateWaves(g) {
  const t = g.elapsed;
  // Latest wave whose telegraph has already begun (may be in 'done' phase now).
  let index = -1;
  for (let i = 0; i < g.waves.length; i += 1) {
    if (t >= g.waves[i].telegraphAt) index = i;
    else break;
  }
  if (index < 0) {
    g.phase = 'idle';
    g.waveIndex = -1;
    return;
  }
  const wave = g.waves[index];
  const phase = wavePhaseAt(wave, t);

  if (index !== g.waveIndex) {
    g.waveIndex = index;
    g.phase = 'idle';
    g.lockWave = -1;
    g.lockIndex = -1;
  }
  if (phase === 'telegraph' && g.phase !== 'telegraph') {
    g.phase = 'telegraph';
    sfx.telegraph();
  }
  if (phase === 'peek' && g.phase !== 'peek') {
    g.phase = 'peek';
    g.revealCross = { x: crosshair.x, y: crosshair.y };
    sfx.peek();
  }
  // Escapes: when a wave's peek window ends, anything unhit is a miss.
  if (phase === 'done' && !g.escapedWaves.has(index)) {
    g.escapedWaves.add(index);
    let escapedHere = 0;
    for (const tgt of wave.targets) {
      if (!g.hitIds.has(tgt.id)) {
        escapedHere += 1;
        g.escaped += 1;
        const pos = targetPositionAt(wave, tgt, wave.hideAt);
        addPopup(g, pos.x, pos.y - 54, 'ESCAPED', COLORS.red, false, 700);
      }
    }
    if (escapedHere > 0) g.streak = 0;
    g.phase = 'done';
  }
}

function shoot(g) {
  if (!g || g.ended) return;
  const t = g.elapsed;
  g.shots += 1;
  recoil = 1;

  const cur = currentWave(g);
  if (cur && t >= cur.wave.revealAt && t < cur.wave.hideAt) {
    const { wave } = cur;
    let best = null;
    let bestDist = Infinity;
    for (const tgt of wave.targets) {
      if (g.hitIds.has(tgt.id)) continue;
      const pos = targetPositionAt(wave, tgt, t);
      const d = Math.hypot(crosshair.x - pos.x, crosshair.y - pos.y);
      if (d <= tgt.radius && d < bestDist) { best = tgt; bestDist = d; }
    }
    if (best) {
      const pos = targetPositionAt(wave, best, t);
      const distAtReveal = Math.hypot(g.revealCross.x - best.x0, g.revealCross.y - best.y);
      const reactionMs = t - wave.revealAt;
      g.streak += 1;
      const res = scoreHit({
        distAtReveal, distAtClick: bestDist, radius: best.radius,
        reactionMs, peekMs: wave.peekMs, streak: g.streak,
      });
      if (res) {
        g.score += res.points;
        g.hits += 1;
        g.bestStreak = Math.max(g.bestStreak, g.streak);
        g.reactions.push(reactionMs);
        g.preAims.push(res.preAim);
        g.lastReactionMs = reactionMs;
        if (res.headshot) g.headshots += 1;
        g.hitIds.add(best.id);
        g.hitMarkers.push({ x: pos.x, y: pos.y, headshot: res.headshot, born: perfNow() });
        addPopup(g, pos.x, pos.y - 34, `+${res.points}`, res.headshot ? COLORS.amber : COLORS.white, true);
        if (res.headshot) addPopup(g, pos.x, pos.y - 66, 'HEADSHOT', COLORS.amber, false, 700);
        if (g.streak >= 2) addPopup(g, pos.x, pos.y - 96, `×${comboMultiplier(g.streak).toFixed(2)}`, COLORS.amber, false, 600);
        addParticles(g, pos.x, pos.y, res.headshot ? COLORS.amber : COLORS.cyan, res.headshot ? 16 : 10);
        g.bursts.push({
          x: pos.x, y: pos.y, r: res.headshot ? best.radius * 1.5 : best.radius * 1.15,
          born: perfNow(), ttl: res.headshot ? 320 : 240, color: res.headshot ? COLORS.amber : COLORS.white,
        });
        g.punch = Math.max(g.punch, res.headshot ? 1.7 : 1.1);
        g.startedAt += res.headshot ? 45 : 22; // hit-stop: a beat of frozen time on the kill
        if (res.headshot) sfx.headshot(); else sfx.hit();
        if (!booth.settings.reducedFlash) frameShake = Math.max(frameShake, res.headshot ? 7 : 4);
        return;
      }
    }
    // Clicked during a peek window but not on a target → miss
    g.streak = 0;
    addPopup(g, crosshair.x, crosshair.y - 30, 'MISS', COLORS.red, false, 650);
    addParticles(g, crosshair.x, crosshair.y, COLORS.red, 5);
    sfx.miss();
    return;
  }

  // No peek window active
  if (cur && t < cur.wave.revealAt) {
    g.early += 1;
    g.streak = 0;
    addPopup(g, crosshair.x, crosshair.y + 62, 'PRE-FIRE ✕', COLORS.red, false, 700);
    g.bursts.push({ x: crosshair.x, y: crosshair.y, r: 34, born: perfNow(), ttl: 260, color: COLORS.red });
    if (!booth.settings.reducedFlash) frameShake = Math.max(frameShake, 5);
    sfx.early();
  } else {
    g.streak = 0;
    addPopup(g, crosshair.x, crosshair.y - 30, 'MISS', COLORS.red, false, 650);
    sfx.miss();
  }
}

function finishRun(g) {
  g.ended = true;
  const stats = {
    score: g.score,
    tier: rankFor(g.score).tier,
    accuracy: accuracy(g.hits, g.shots),
    avgReactionMs: mean(g.reactions),
    avgPreAim: mean(g.preAims),
    bestStreak: g.bestStreak,
    headshots: g.headshots,
    hits: g.hits,
    shots: g.shots,
    early: g.early,
    escaped: g.escaped,
    sessionMs: g.sessionMs,
  };
  const at = new Date().toISOString();
  const entry = buildEntry({
    name: booth.name || 'YOU',
    stats,
    at,
    id: `run-${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
  });
  const added = leaderboard.add(entry);
  broadcastLeaderboard();
  broadcast({ type: 'live', active: false });
  sfx.end();
  if (added && added.isBest) setTimeout(() => sfx.record(), 380);
  return {
    ...stats,
    rank: added ? added.rank : null,
    isBest: !!(added && added.isBest),
    best: added ? added.best : stats.score,
    name: booth.name || 'YOU',
    at,
  };
}

// ---------------------------------------------------------------------------
// Screen rendering (DOM)
// ---------------------------------------------------------------------------

function refreshAttract() {
  const best = leaderboard.best();
  if (best) {
    el.attractBest.innerHTML = `<span class="best-name">${escapeHtml(best.name)}</span><span class="best-score">${formatScore(best.score)}</span>`;
    el.attractMeta.textContent = `TODAY'S CHAMPION · ${leaderboard.size()} RUN${leaderboard.size() === 1 ? '' : 'S'}`;
  } else {
    el.attractBest.innerHTML = '<span class="best-name">— — —</span><span class="best-score">0</span>';
    el.attractMeta.textContent = 'NO RUNS YET · BE THE FIRST';
  }
}

function refreshNameSlots() {
  el.nameSlots.forEach((slot, i) => {
    const ch = booth.name[i] || '';
    slot.textContent = ch || '';
    slot.classList.toggle('filled', !!ch);
    slot.classList.toggle('caret', i === booth.name.length);
  });
}

function refreshResult() {
  const r = booth.result;
  if (!r) return;
  el.resultScore.textContent = formatScore(r.score);
  el.resultTier.textContent = `${r.tier} · ${rankFor(r.score).label}`;
  el.resultTier.dataset.tier = r.tier;
  el.resultTier.classList.remove('stamp');
  void el.resultTier.offsetWidth;
  el.resultTier.classList.add('stamp');
  el.resultNewBest.style.display = r.isBest ? 'block' : 'none';
  el.resultRankLine.textContent = r.rank
    ? `TODAY'S RANK #${r.rank} OF ${leaderboard.size()}  ·  BEST ${formatScore(r.best)}`
    : '';
  el.resultStats.innerHTML = [
    ['ACCURACY', `${Math.round(r.accuracy * 100)}%`, `${r.hits}/${r.shots} shots`],
    ['AVG REACTION', formatMs(r.avgReactionMs), r.avgReactionMs ? rateReaction(r.avgReactionMs) : '—'],
    ['PRE-AIM', formatPct(r.avgPreAim), r.avgPreAim != null ? ratePreAim(r.avgPreAim) : '—'],
    ['BEST STREAK', `${r.bestStreak}`, `${r.headshots} headshot${r.headshots === 1 ? '' : 's'}`],
    ['PRE-FIRE', `${r.early}`, r.early === 0 ? 'clean trigger' : 'streak broken'],
    ['ESCAPED', `${r.escaped}`, r.escaped === 0 ? 'nothing got away' : 'targets slipped'],
  ].map(([k, v, sub], i) => `<div class="stat" style="animation-delay:${60 + i * 55}ms"><div class="stat-k">${k}</div><div class="stat-v">${v}</div><div class="stat-s">${sub}</div></div>`).join('');
  animateScore(r.score);
}

let scoreAnimFrame = 0;
function animateScore(target) {
  if (typeof requestAnimationFrame !== 'function') return;
  cancelAnimationFrame(scoreAnimFrame);
  const startAt = performance.now();
  const dur = 950;
  const step = (t) => {
    const u = Math.min(1, (t - startAt) / dur);
    const e = 1 - (1 - u) ** 3;
    el.resultScore.textContent = formatScore(Math.round(target * e));
    if (u < 1) scoreAnimFrame = requestAnimationFrame(step);
  };
  el.resultScore.textContent = '0';
  scoreAnimFrame = requestAnimationFrame(step);
}

function rateReaction(ms) {
  if (ms <= 250) return 'pro-grade';
  if (ms <= 340) return 'sharp';
  if (ms <= 450) return 'solid';
  return 'slow side';
}

function ratePreAim(p) {
  if (p >= 0.8) return 'crosshair already there';
  if (p >= 0.6) return 'good discipline';
  if (p >= 0.4) return 'chasing the peek';
  return 'reaction-flicking';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function popCountdown() {
  if (typeof el.countdownNum.animate !== 'function') return;
  if (booth.settings.reducedFlash) return;
  el.countdownNum.animate(
    [{ transform: 'scale(1.5)', opacity: 0.2 }, { transform: 'scale(1)', opacity: 1 }],
    { duration: 420, easing: 'cubic-bezier(0.2, 0.9, 0.2, 1)' },
  );
}

function applyScreen(prev, next, now) {
  if (prev === next) return;
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  screenShownAt = now;

  if (next === 'attract') {
    refreshAttract();
    el.attract.classList.add('active');
    game = null;
    broadcast({ type: 'live', active: false });
    broadcastLeaderboard();
  } else if (next === 'name') {
    el.name.classList.add('active');
    refreshNameSlots();
  } else if (next === 'countdown') {
    el.countdown.classList.add('active');
    countBeepsPlayed = 0;
    el.countdownNum.textContent = '3';
    popCountdown();
  } else if (next === 'play') {
    el.countdown.classList.remove('active');
    const seed = devSeed != null ? devSeed : (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    devSeed = null;
    game = newGame(seed);
    crosshair = { x: W / 2, y: HEAD_Y };
    recoil = 0;
    frameShake = 0;
    broadcast({ type: 'live', active: true, name: booth.name || 'YOU', score: 0, timeLeftMs: game.sessionMs, sessionMs: game.sessionMs });
  } else if (next === 'result') {
    el.result.classList.add('active');
    refreshResult();
  }
}

function dispatch(event) {
  const now = perfNow();
  const prev = booth.screen;
  booth = boothReduce(booth, { ...event, now });
  applyScreen(prev, booth.screen, now);
  if (booth.screen !== 'result') el.result.classList.remove('active');
  if (booth.screen !== 'name') el.name.classList.remove('active');
  if (booth.screen !== 'attract') el.attract.classList.remove('active');
  if (booth.screen !== 'countdown') el.countdown.classList.remove('active');
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

function toLogical(clientX, clientY) {
  const rect = el.canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return { x: W / 2, y: H / 2 };
  return {
    x: ((clientX - rect.left) / rect.width) * W,
    y: ((clientY - rect.top) / rect.height) * H,
  };
}

window.addEventListener('pointermove', (e) => {
  const p = toLogical(e.clientX, e.clientY);
  crosshair = { x: Math.max(0, Math.min(W, p.x)), y: Math.max(0, Math.min(H, p.y)) };
  lastPointer = perfNow();
});

el.app.addEventListener('pointerdown', (e) => {
  unlockAudio();
  if (e.target.closest('button, .key, .operator-panel')) return;
  if (booth.screen === 'attract') {
    sfx.ui();
    dispatch({ type: 'START' });
  } else if (booth.screen === 'play' && game) {
    e.preventDefault();
    const p = toLogical(e.clientX, e.clientY);
    crosshair = { x: p.x, y: p.y };
    shoot(game);
  }
}, { passive: false });

el.playAgainBtn.addEventListener('click', () => {
  unlockAudio();
  sfx.ui();
  dispatch({ type: 'PLAY_AGAIN' });
});

// Name keypad
(function buildKeypad() {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  for (const ch of letters) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'key';
    b.textContent = ch;
    b.addEventListener('click', () => { unlockAudio(); sfx.ui(); dispatch({ type: 'NAME_CHAR', char: ch }); refreshNameSlots(); });
    el.keypad.appendChild(b);
  }
  const del = document.createElement('button');
  del.type = 'button'; del.className = 'key key-wide'; del.textContent = '⌫';
  del.addEventListener('click', () => { sfx.ui(); dispatch({ type: 'NAME_DEL' }); refreshNameSlots(); });
  el.keypad.appendChild(del);
  const skip = document.createElement('button');
  skip.type = 'button'; skip.className = 'key key-wide key-go'; skip.textContent = 'PLAY ▶';
  skip.addEventListener('click', () => { unlockAudio(); sfx.ui(); dispatch({ type: 'NAME_SKIP' }); });
  el.keypad.appendChild(skip);
}());

window.addEventListener('keydown', (e) => {
  if (e.key === 'o' || e.key === 'O') toggleOperator();
  if (e.key === 'Escape') {
    if (el.operator.classList.contains('open')) toggleOperator(false);
    else if (booth.screen !== 'attract') dispatch({ type: 'ABORT' });
    return;
  }
  if (booth.screen === 'name') {
    if (/^[a-zA-Z0-9]$/.test(e.key)) { dispatch({ type: 'NAME_CHAR', char: e.key }); refreshNameSlots(); }
    else if (e.key === 'Backspace') { dispatch({ type: 'NAME_DEL' }); refreshNameSlots(); }
    else if (e.key === 'Enter') dispatch({ type: 'NAME_SKIP' });
  } else if (booth.screen === 'attract' && (e.key === 'Enter' || e.key === ' ')) {
    dispatch({ type: 'START' });
  } else if (booth.screen === 'result' && (e.key === 'Enter' || e.key === ' ')) {
    dispatch({ type: 'PLAY_AGAIN' });
  }
});

// ---------------------------------------------------------------------------
// Operator panel
// ---------------------------------------------------------------------------

function toggleOperator(force) {
  const show = force != null ? force : !el.operator.classList.contains('open');
  el.operator.classList.toggle('open', show);
  if (show) syncOperatorUi();
}

function syncOperatorUi() {
  document.querySelectorAll('[data-session]').forEach((b) => {
    b.classList.toggle('on', Number(b.dataset.session) === booth.settings.sessionMs);
  });
  const s = $('#op-sound'); if (s) s.checked = booth.settings.sound;
  const rf = $('#op-flash'); if (rf) rf.checked = booth.settings.reducedFlash;
  const info = $('#op-info');
  if (info) info.textContent = `${leaderboard.size()} runs stored locally · ${leaderboard.best() ? formatScore(leaderboard.best().score) : '—'} best`;
}

function updateSetting(key, value) {
  booth = boothReduce(booth, { type: 'SET_SETTING', key, value });
  settings = booth.settings;
  saveSettings(settings);
  setSoundEnabled(settings.sound);
  el.soundBtn.classList.toggle('muted', !settings.sound);
  broadcast({ type: 'settings', ...settings });
  syncOperatorUi();
}

document.querySelectorAll('[data-session]').forEach((b) => {
  b.addEventListener('click', () => updateSetting('sessionMs', Number(b.dataset.session)));
});
$('#op-sound')?.addEventListener('change', (e) => updateSetting('sound', e.target.checked));
$('#op-flash')?.addEventListener('change', (e) => updateSetting('reducedFlash', e.target.checked));
$('#op-close')?.addEventListener('click', () => toggleOperator(false));
$('#op-display')?.addEventListener('click', () => window.open('display.html', 'preaim-display', 'width=1280,height=720'));
$('#op-clear')?.addEventListener('click', () => {
  // eslint-disable-next-line no-alert
  if (window.confirm('Clear the local leaderboard? This cannot be undone.')) {
    leaderboard.clear();
    broadcastLeaderboard();
    refreshAttract();
    syncOperatorUi();
  }
});
$('#op-csv')?.addEventListener('click', () => {
  const blob = new Blob([leaderboard.toCSV()], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `preaim-leaderboard-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
el.operatorBtn?.addEventListener('click', () => toggleOperator());
el.soundBtn?.addEventListener('click', () => { updateSetting('sound', !booth.settings.sound); });
if (params.get('operator') === '1') el.operatorBtn.style.display = 'inline-flex';

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  el.canvas.width = W * dpr;
  el.canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

function tick() {
  const now = perfNow();

  // booth timers
  if (booth.screen === 'countdown') {
    const num = countdownNumber(booth, now);
    if (el.countdownNum.textContent !== String(num)) {
      el.countdownNum.textContent = String(num);
      popCountdown();
    }
    if (num !== countBeepsPlayed) {
      countBeepsPlayed = num;
      if (num > 0) sfx.count();
    }
  }
  if (booth.screen === 'result') {
    const left = resultLeft(booth, now);
    el.resultAuto.textContent = `NEXT PLAYER IN ${Math.ceil(left / 1000)}S`;
  }
  const prev = booth.screen;
  booth = boothReduce(booth, { type: 'TICK', now });
  if (booth.screen !== prev) {
    if (prev === 'countdown' && booth.screen === 'play') sfx.go();
    applyScreen(prev, booth.screen, now);
  }

  // ---------------- draw ----------------
  ctx.save();
  ctx.clearRect(0, 0, W, H);

  if (booth.screen === 'play' && game) {
    game.elapsed = Math.min(game.sessionMs, now - game.startedAt);
    updateWaves(game);

    // level-up banner each time the session enters a new quarter
    const lv = levelForTime(game.elapsed, game.sessionMs);
    if (lv !== game.level) {
      game.level = lv;
      const cfg = levelConfig(lv);
      game.levelBanner = { level: lv, name: cfg.name, hint: cfg.hint, born: now, ttl: 1800 };
      sfx.level();
    }

    // final three-second ticks
    const secLeft = Math.ceil((game.sessionMs - game.elapsed) / 1000);
    if (secLeft <= 3 && secLeft >= 1 && secLeft !== game.lastTickSec) {
      game.lastTickSec = secLeft;
      sfx.tick();
    }

    const shake = booth.settings.reducedFlash ? 0 : frameShake;
    if (shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      frameShake *= 0.86;
    }

    // zoom punch toward the crosshair on a hit
    const punch = booth.settings.reducedFlash ? 0 : game.punch;
    if (punch > 0.01) {
      const z = 1 + punch * 0.014;
      ctx.translate(crosshair.x, crosshair.y);
      ctx.scale(z, z);
      ctx.translate(-crosshair.x, -crosshair.y);
    }

    drawBackground(ctx, now);
    drawPillars(ctx);

    const cur = currentWave(game);
    let lockInfo = { locked: false, index: -1 };
    if (cur) {
      const { wave } = cur;
      const phase = wavePhaseAt(wave, game.elapsed);
      if (phase === 'telegraph') {
        lockInfo = preAimLock(wave, crosshair, game.elapsed);
        if (lockInfo.locked && game.lockWave !== cur.index) {
          game.lockWave = cur.index;
          game.lockIndex = lockInfo.index;
          sfx.lock();
          const tgt = wave.targets[lockInfo.index];
          game.bursts.push({ x: tgt.x0, y: tgt.y, r: tgt.radius + 16, born: now, ttl: 280, color: COLORS.green });
        }
        wave.targets.forEach((tgt, i) => {
          drawTelegraph(ctx, wave, tgt, game.elapsed, booth.settings.reducedFlash, lockInfo.locked && lockInfo.index === i);
        });
      } else if (phase === 'peek') {
        for (const tgt of wave.targets) {
          if (!game.hitIds.has(tgt.id)) drawTarget(ctx, wave, tgt, game.elapsed);
        }
      }
    }

    game.bursts = game.bursts.filter((b) => now - b.born < b.ttl);
    drawBursts(ctx, game.bursts, now);
    drawParticles(ctx, game.particles, now);
    for (const hm of game.hitMarkers) drawHitMarker(ctx, hm, now);
    drawPopups(ctx, game.popups, now);
    drawLevelBanner(ctx, game.levelBanner, now);
    drawVignette(ctx);

    // crosshair state (colour feedback when on a live target or locked on the marker)
    let chState = 'idle';
    if (cur && wavePhaseAt(cur.wave, game.elapsed) === 'telegraph' && lockInfo.locked) chState = 'lock';
    if (cur && wavePhaseAt(cur.wave, game.elapsed) === 'peek') {
      for (const tgt of cur.wave.targets) {
        if (game.hitIds.has(tgt.id)) continue;
        const pos = targetPositionAt(cur.wave, tgt, game.elapsed);
        const d = Math.hypot(crosshair.x - pos.x, crosshair.y - pos.y);
        if (d <= tgt.headRadius) { chState = 'head'; break; }
        if (d <= tgt.radius) { chState = 'body'; }
      }
    }
    drawCrosshair(ctx, crosshair.x, crosshair.y, { recoil, state: chState, t: now });
    drawMuzzleFlash(ctx, crosshair.x, crosshair.y, recoil);

    drawHud(ctx, {
      score: game.score,
      streak: game.streak,
      timeLeftMs: game.sessionMs - game.elapsed,
      sessionMs: game.sessionMs,
      level: levelForTime(game.elapsed, game.sessionMs),
      levelName: levelConfig(levelForTime(game.elapsed, game.sessionMs)).name,
      accuracy: accuracy(game.hits, game.shots),
      lastReactionMs: game.lastReactionMs,
      shots: game.shots,
    });

    // live score to the display screen
    if (now - lastLivePost > 180) {
      lastLivePost = now;
      broadcast({
        type: 'live', active: true, name: booth.name || 'YOU', score: game.score,
        timeLeftMs: Math.max(0, game.sessionMs - game.elapsed), sessionMs: game.sessionMs,
        level: levelForTime(game.elapsed, game.sessionMs),
      });
    }

    if (game.elapsed >= game.sessionMs && !game.ended) {
      const result = finishRun(game);
      dispatch({ type: 'RUN_END', result });
    }
  } else if (booth.screen === 'attract' || booth.screen === 'name' || booth.screen === 'countdown' || booth.screen === 'result') {
    drawBackground(ctx, now);
    drawPillars(ctx);
    if (booth.screen === 'attract' || booth.screen === 'name') drawIdleDemo(ctx, now);
    drawVignette(ctx);
  }

  ctx.restore();

  recoil = Math.max(0, recoil - 0.09);
  if (flash > 0) flash = Math.max(0, flash - 0.05);
  if (game) game.punch = Math.max(0, game.punch - 0.1);

  requestAnimationFrame(tick);
}

// initial screen
el.attract.classList.add('active');
refreshAttract();
requestAnimationFrame(tick);

// ---------------------------------------------------------------------------
// Dev hooks (only with ?dev=1) — used by the local verification script
// ---------------------------------------------------------------------------

if (DEV) {
  window.__PREAIM_DEV__ = {
    get booth() { return booth; },
    get game() { return game; },
    get leaderboard() { return leaderboard; },
    get crosshair() { return crosshair; },
    setCrosshair(x, y) { crosshair = { x, y }; },
    seedNext(seed) { devSeed = seed; },
    shoot() { if (game) shoot(game); },
    dispatch,
    currentWave: () => currentWave(game),
    targetPositionAt,
    wavePhaseAt,
    forceScreen(name, now = perfNow()) {
      if (name === 'play') {
        booth = { ...booth, screen: 'countdown', screenEnteredAt: now - COUNTDOWN_MS };
        dispatch({ type: 'TICK' });
      } else if (name === 'result') {
        if (game) {
          const result = finishRun(game);
          dispatch({ type: 'RUN_END', result });
        }
      }
    },
  };
}
