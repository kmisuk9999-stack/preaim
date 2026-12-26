// PREAIM — render.js
// All canvas drawing for the range, targets, HUD and effects. Stateless helpers;
// the caller passes a CanvasRenderingContext2D + logical 1280x720 coordinates.

import {
  W, H, PILLAR_XS, PILLAR_W, PILLAR_TOP, FLOOR_Y, HEAD_Y,
  targetPositionAt, wavePhaseAt, formatScore, formatClock, comboMultiplier,
} from './engine.js';

const FONT_SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Liberation Sans", "FreeSans", "DejaVu Sans", sans-serif';
const FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", "DejaVu Sans Mono", "FreeMono", monospace';
const sans = (weight, px) => `${weight} ${px}px ${FONT_SANS}`;
const mono = (weight, px) => `${weight} ${px}px ${FONT_MONO}`;

export const COLORS = Object.freeze({
  bg0: '#070b14',
  bg1: '#0d1730',
  panel: '#101b31',
  line: '#1c2c4a',
  cyan: '#3fe0ff',
  cyanDim: '#1b7f99',
  amber: '#ffb347',
  red: '#ff5470',
  green: '#4dffa6',
  white: '#eaf2ff',
  muted: '#667794',
});

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function easeOutCubic(u) {
  const t = 1 - Math.min(1, Math.max(0, u));
  return 1 - t * t * t;
}

// ---------------------------------------------------------------------------
// Background + range
// ---------------------------------------------------------------------------

export function drawBackground(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0a1224');
  g.addColorStop(0.55, COLORS.bg1);
  g.addColorStop(1, '#060a12');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // far wall grid
  ctx.save();
  ctx.strokeStyle = 'rgba(63, 224, 255, 0.045)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 80) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, FLOOR_Y); ctx.stroke();
  }
  for (let y = 80; y <= FLOOR_Y; y += 80) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  ctx.restore();

  // horizon glow
  const hg = ctx.createLinearGradient(0, FLOOR_Y - 40, 0, FLOOR_Y + 40);
  hg.addColorStop(0, 'rgba(63,224,255,0)');
  hg.addColorStop(0.5, 'rgba(63,224,255,0.10)');
  hg.addColorStop(1, 'rgba(63,224,255,0)');
  ctx.fillStyle = hg;
  ctx.fillRect(0, FLOOR_Y - 40, W, 80);

  // floor
  const fg = ctx.createLinearGradient(0, FLOOR_Y, 0, H);
  fg.addColorStop(0, '#0b1528');
  fg.addColorStop(1, '#05080f');
  ctx.fillStyle = fg;
  ctx.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);

  // floor perspective lines
  ctx.save();
  ctx.strokeStyle = 'rgba(63,224,255,0.07)';
  ctx.lineWidth = 1.5;
  const vx = W / 2;
  for (let i = -8; i <= 8; i += 1) {
    const xb = vx + i * 190;
    const xt = vx + i * 96;
    ctx.beginPath(); ctx.moveTo(xt, FLOOR_Y); ctx.lineTo(xb, H); ctx.stroke();
  }
  for (let k = 1; k <= 4; k += 1) {
    const y = FLOOR_Y + (H - FLOOR_Y) * (k / 5) ** 1.6;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  ctx.restore();

  // head-height guide
  ctx.save();
  ctx.setLineDash([10, 12]);
  ctx.strokeStyle = 'rgba(234,242,255,0.08)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(36, HEAD_Y); ctx.lineTo(W - 36, HEAD_Y); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(234,242,255,0.28)';
  ctx.font = mono(600, 11);
  ctx.textAlign = 'left';
  ctx.fillText('HEAD LINE', 36, HEAD_Y - 10);
  ctx.restore();

  // ambient dust
  ctx.save();
  for (let i = 0; i < 18; i += 1) {
    const px = ((i * 173 + t * (0.006 + (i % 5) * 0.002)) % (W + 60)) - 30;
    const py = 80 + ((i * 97) % 520);
    ctx.fillStyle = `rgba(63,224,255,${0.05 + (i % 4) * 0.02})`;
    ctx.beginPath(); ctx.arc(px, py, 1.4 + (i % 3) * 0.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function drawPillars(ctx) {
  const labels = ['A', 'B', 'C', 'D'];
  PILLAR_XS.forEach((cx, i) => {
    const x = cx - PILLAR_W / 2;
    const y = PILLAR_TOP;
    const h = FLOOR_Y - PILLAR_TOP;
    const g = ctx.createLinearGradient(x, 0, x + PILLAR_W, 0);
    g.addColorStop(0, '#1a2a48');
    g.addColorStop(0.5, '#14213a');
    g.addColorStop(1, '#0d172a');
    ctx.fillStyle = g;
    rr(ctx, x, y, PILLAR_W, h, 10);
    ctx.fill();

    // top edge light
    ctx.save();
    ctx.strokeStyle = 'rgba(63,224,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 12, y + 1.5); ctx.lineTo(x + PILLAR_W - 12, y + 1.5); ctx.stroke();
    ctx.restore();

    // inner panel + label
    ctx.fillStyle = 'rgba(7,11,20,0.45)';
    rr(ctx, x + 14, y + 26, PILLAR_W - 28, h - 52, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(102,119,148,0.65)';
    ctx.font = mono(700, 13);
    ctx.textAlign = 'center';
    ctx.fillText(labels[i], cx, FLOOR_Y - 18);
  });
}

// ---------------------------------------------------------------------------
// Telegraph + targets
// ---------------------------------------------------------------------------

/** Corner-bracket pre-aim marker at a target's home position. Turns green and
 * says LOCKED once the crosshair is resting inside the target's kill radius. */
export function drawTelegraph(ctx, wave, target, t, reducedFlash = false, locked = false) {
  const phase = t < wave.revealAt ? (t - wave.telegraphAt) / wave.telegraphMs : 1;
  const p = Math.min(1, Math.max(0, phase));
  const r = target.radius + 16;
  const cx = target.x0;
  const cy = target.y;
  const accent = locked ? COLORS.green : COLORS.cyan;
  const pulse = reducedFlash ? 0.85 : 0.62 + 0.38 * Math.sin(t * 0.018);
  const alpha = (0.45 + 0.55 * pulse) * Math.min(1, p * 4 + 0.15);

  ctx.save();

  // the holding zone lights up once the crosshair is on it
  if (locked) {
    const halo = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.6);
    halo.addColorStop(0, 'rgba(77,255,166,0.22)');
    halo.addColorStop(1, 'rgba(77,255,166,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.6, 0, Math.PI * 2); ctx.fill();
  }

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = accent;
  ctx.lineWidth = locked ? 3.5 : 3;
  ctx.lineCap = 'round';
  const arm = 14;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * r, cy + sy * (r - arm));
    ctx.lineTo(cx + sx * r, cy + sy * r);
    ctx.lineTo(cx + sx * (r - arm), cy + sy * r);
    ctx.stroke();
  }

  // countdown arc: shrinks as the peek approaches
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p));
  ctx.stroke();

  // peek-direction chevron (from behind the pillar toward the head spot)
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.9 * pulse;
  const dir = target.x0 >= PILLAR_XS[target.slot] ? 1 : -1;
  const bx = cx - dir * (r + 26);
  ctx.beginPath();
  ctx.moveTo(bx + dir * 12, cy);
  ctx.lineTo(bx - dir * 4, cy - 9);
  ctx.lineTo(bx - dir * 4, cy + 9);
  ctx.closePath();
  ctx.fill();

  // label
  ctx.globalAlpha = 0.95;
  ctx.fillStyle = accent;
  ctx.font = mono(700, locked ? 13 : 12);
  ctx.textAlign = 'center';
  ctx.fillText(locked ? 'LOCKED' : 'PRE-AIM', cx, cy - r - 22);
  ctx.restore();
}

/** Draws the enemy bot peeking out of cover (original geometric silhouette). */
export function drawTarget(ctx, wave, target, t) {
  const pos = targetPositionAt(wave, target, t);
  const sinceReveal = t - wave.revealAt;
  const u = Math.min(1, Math.max(0, sinceReveal / 110));
  const slideIn = (1 - easeOutCubic(u)) * -target.side * 62;
  const x = pos.x + slideIn;
  const y = pos.y;
  const r = target.radius;

  ctx.save();
  // reveal flash: a quick white ring the instant the head pops out
  const revealK = Math.max(0, 1 - sinceReveal / 110);
  if (revealK > 0) {
    ctx.globalAlpha = revealK * 0.75;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, r + 6 + (1 - revealK) * 16, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // soft body glow
  const glow = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 3.4);
  glow.addColorStop(0, 'rgba(255,179,71,0.20)');
  glow.addColorStop(1, 'rgba(255,179,71,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, r * 3.4, 0, Math.PI * 2); ctx.fill();

  // shoulders
  ctx.fillStyle = '#22314f';
  rr(ctx, x - r * 1.55, y + r * 0.35, r * 3.1, r * 2.4, r * 0.55);
  ctx.fill();
  ctx.strokeStyle = 'rgba(63,224,255,0.30)';
  ctx.lineWidth = 2;
  rr(ctx, x - r * 1.55, y + r * 0.35, r * 3.1, r * 2.4, r * 0.55);
  ctx.stroke();

  // neck
  ctx.fillStyle = '#1a2742';
  ctx.fillRect(x - r * 0.34, y + r * 0.68, r * 0.68, r * 0.5);

  // helmet (head hitbox)
  const hg = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r * 1.05);
  hg.addColorStop(0, '#4a5f88');
  hg.addColorStop(0.65, '#263858');
  hg.addColorStop(1, '#16233c');
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(234,242,255,0.38)';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();

  // visor
  ctx.fillStyle = COLORS.amber;
  rr(ctx, x - r * 0.62, y - r * 0.2, r * 1.24, r * 0.34, r * 0.16);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,243,214,0.95)';
  rr(ctx, x - r * 0.5, y - r * 0.14, r * 0.55, r * 0.1, r * 0.05);
  ctx.fill();

  // crest line (small original detail)
  ctx.strokeStyle = 'rgba(63,224,255,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y - r * 0.98);
  ctx.lineTo(x, y - r * 0.55);
  ctx.stroke();

  // head-shot core hint
  ctx.strokeStyle = 'rgba(255,179,71,0.30)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 5]);
  ctx.beginPath(); ctx.arc(x, y, target.headRadius, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Crosshair
// ---------------------------------------------------------------------------

export function drawCrosshair(ctx, x, y, { recoil = 0, state = 'idle', t = 0 } = {}) {
  const color = state === 'head' ? COLORS.amber : state === 'lock' ? COLORS.green : state === 'body' ? COLORS.cyan : COLORS.white;
  const r = 13 + recoil * 9;
  const gap = 5 + recoil * 6;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.2;
  if (state === 'lock') {
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.3 * Math.sin(t * 0.02);
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, r + 7, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x + dx * (r + gap), y + dy * (r + gap));
    ctx.lineTo(x + dx * (r + gap + 9), y + dy * (r + gap + 9));
    ctx.stroke();
  }
  if (recoil > 0.01) {
    ctx.globalAlpha = recoil * 0.7;
    ctx.beginPath(); ctx.arc(x, y, r + 10 + (1 - recoil) * 16, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

/** Short four-point muzzle flash at the crosshair on every shot. */
export function drawMuzzleFlash(ctx, x, y, k) {
  if (k <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, k);
  ctx.strokeStyle = '#fff7e0';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  const inner = 10 + (1 - k) * 6;
  const len = 18 + (1 - k) * 16;
  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.fillStyle = `rgba(255,255,255,${0.5 * k})`;
  ctx.beginPath(); ctx.arc(x, y, 5 + (1 - k) * 5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Expanding rings: hit confirmations and the lock-on snap. */
export function drawBursts(ctx, bursts, now) {
  if (!bursts || !bursts.length) return;
  ctx.save();
  for (const b of bursts) {
    const age = (now - b.born) / (b.ttl || 260);
    if (age < 0 || age >= 1) continue;
    const k = 1 - (1 - age) * (1 - age);
    ctx.globalAlpha = (1 - age) * 0.9;
    ctx.strokeStyle = b.color || COLORS.white;
    ctx.lineWidth = Math.max(1, 4 * (1 - age));
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (0.6 + k * 1.1), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

export function drawPopups(ctx, popups, now) {
  ctx.save();
  ctx.textAlign = 'center';
  for (const p of popups) {
    const age = (now - p.born) / (p.ttl || 900);
    if (age >= 1) continue;
    const y = p.y - easeOutCubic(age) * 46;
    ctx.globalAlpha = 1 - age * age;
    ctx.font = p.big ? sans(800, 26) : sans(800, 19);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(5,8,15,0.85)';
    ctx.strokeText(p.text, p.x, y);
    ctx.fillStyle = p.color || COLORS.white;
    ctx.fillText(p.text, p.x, y);
  }
  ctx.restore();
}

export function drawParticles(ctx, particles, now) {
  ctx.save();
  for (const pt of particles) {
    const age = (now - pt.born) / (pt.ttl || 480);
    if (age >= 1) continue;
    const x = pt.x + pt.vx * age * (pt.ttl || 480) / 1000;
    const y = pt.y + pt.vy * age * (pt.ttl || 480) / 1000 + 140 * age * age;
    ctx.globalAlpha = 1 - age;
    ctx.fillStyle = pt.color || COLORS.cyan;
    ctx.beginPath(); ctx.arc(x, y, pt.size || 2.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function drawHitMarker(ctx, hit, now) {
  const age = (now - hit.born) / 260;
  if (age >= 1) return;
  const k = 1 + age * 0.9;
  const r = 12 * k;
  ctx.save();
  ctx.globalAlpha = 1 - age;
  ctx.strokeStyle = hit.headshot ? COLORS.amber : COLORS.white;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(hit.x + sx * r, hit.y + sy * r);
    ctx.lineTo(hit.x + sx * (r + 10), hit.y + sy * (r + 10));
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

export function drawHud(ctx, s) {
  // s: { score, streak, timeLeftMs, sessionMs, level, levelName, accuracy, lastReactionMs, bestStreak }
  const pad = 28;
  ctx.save();
  ctx.textBaseline = 'alphabetic';

  // score block (top-left)
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.muted;
  ctx.font = mono(700, 12);
  ctx.fillText('SCORE', pad, 34);
  ctx.fillStyle = COLORS.white;
  ctx.font = sans(800, 46);
  ctx.fillText(formatScore(s.score), pad, 78);

  // streak pill with the five-step multiplier pips
  if (s.streak >= 2) {
    const mult = comboMultiplier(s.streak);
    const label = `STREAK ${s.streak}  ×${mult.toFixed(2)}`;
    ctx.font = mono(800, 14);
    const labelW = ctx.measureText(label).width;
    const w = labelW + 5 * 12 + 34;
    ctx.fillStyle = 'rgba(255,179,71,0.16)';
    rr(ctx, pad, 92, w, 28, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(255,179,71,0.65)';
    ctx.lineWidth = 1.5;
    rr(ctx, pad, 92, w, 28, 14); ctx.stroke();
    ctx.fillStyle = COLORS.amber;
    ctx.fillText(label, pad + 11, 111);
    const px = pad + 11 + labelW + 12;
    for (let i = 0; i < 5; i += 1) {
      ctx.fillStyle = i < Math.min(5, s.streak) ? COLORS.amber : 'rgba(255,179,71,0.22)';
      rr(ctx, px + i * 12, 102, 8, 8, 2); ctx.fill();
    }
  }

  // timer + level (top-centre)
  const barW = 440;
  const barX = (W - barW) / 2;
  const barY = 30;
  const frac = Math.max(0, Math.min(1, s.timeLeftMs / s.sessionMs));
  const urgent = s.timeLeftMs <= 5000;
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.white;
  ctx.font = mono(800, 15);
  ctx.fillText(`LV ${s.level} · ${s.levelName}`, W / 2, 22);
  ctx.fillStyle = 'rgba(28,44,74,0.9)';
  rr(ctx, barX, barY, barW, 10, 5); ctx.fill();
  const tg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
  tg.addColorStop(0, COLORS.cyan);
  tg.addColorStop(1, frac < 0.2 ? COLORS.red : '#7c6bff');
  ctx.fillStyle = tg;
  rr(ctx, barX, barY, Math.max(6, barW * frac), 10, 5); ctx.fill();
  // level quarter ticks
  ctx.fillStyle = 'rgba(5,8,15,0.95)';
  for (const q of [0.25, 0.5, 0.75]) ctx.fillRect(barX + barW * q - 1.5, barY, 3, 10);
  ctx.fillStyle = urgent ? COLORS.red : COLORS.muted;
  ctx.font = mono(urgent ? 800 : 700, urgent ? 14 : 12);
  ctx.fillText(formatClock(s.timeLeftMs), W / 2, barY + 30);

  // live stats (top-right, below the sound button)
  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.muted;
  ctx.font = mono(700, 12);
  ctx.fillText('ACCURACY', W - pad, 86);
  ctx.fillStyle = COLORS.white;
  ctx.font = sans(800, 24);
  ctx.fillText(`${Math.round(s.accuracy * 100)}%`, W - pad, 114);
  ctx.fillStyle = COLORS.muted;
  ctx.font = mono(700, 12);
  ctx.fillText(s.lastReactionMs ? `LAST ${Math.round(s.lastReactionMs)} ms` : 'LAST —', W - pad, 138);
  ctx.fillText(`SHOTS ${s.shots}`, W - pad, 158);

  // bottom hint
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(102,119,148,0.85)';
  ctx.font = mono(600, 12);
  ctx.fillText('AIM AT THE MARKER  ·  CLICK WHEN THE HEAD POPS  ·  NO PRE-FIRE', pad, H - 26);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(s.sessionMs / 1000)}S RUN`, W - pad, H - 26);

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Level-up banner (slides in over the range for ~1.7 s)
// ---------------------------------------------------------------------------

export function drawLevelBanner(ctx, banner, now) {
  if (!banner) return;
  const age = (now - banner.born) / (banner.ttl || 1700);
  if (age < 0 || age >= 1) return;
  const inK = easeOutCubic(Math.min(1, age / 0.16));
  const outK = Math.min(1, Math.max(0, (age - 0.78) / 0.22));
  const a = (1 - outK) * inK;
  const bandH = 104;
  const cy = 196;
  const dy = (1 - inK) * 14;
  ctx.save();
  ctx.fillStyle = `rgba(5,8,15,${0.74 * a})`;
  ctx.fillRect(0, cy - bandH / 2 + dy, W, bandH);
  ctx.fillStyle = `rgba(63,224,255,${0.85 * a})`;
  ctx.fillRect(0, cy - bandH / 2 + dy, W, 2);
  ctx.fillRect(0, cy + bandH / 2 + dy - 2, W, 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = `rgba(234,242,255,${a})`;
  ctx.font = sans(900, 38);
  ctx.fillText(`LEVEL ${banner.level} · ${banner.name}`, W / 2, cy + 4 + dy);
  ctx.fillStyle = `rgba(63,224,255,${a})`;
  ctx.font = mono(700, 14);
  ctx.fillText(banner.hint || '', W / 2, cy + 32 + dy);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Attract-mode idle animation
// ---------------------------------------------------------------------------

export function drawIdleDemo(ctx, t) {
  // A silent loop behind the attract overlay: marker pulses, bot peeks, crosshair snaps.
  const period = 2600;
  const cycle = (t % period) / period;
  const slot = Math.floor(t / period) % PILLAR_XS.length;
  const side = slot % 2 === 0 ? 1 : -1;
  const x = PILLAR_XS[slot] + side * 78;
  const wave = {
    level: 1, kind: 'single', telegraphAt: 0, revealAt: period * 0.55, hideAt: period * 0.9, peekMs: period * 0.35,
    targets: [{ id: 'demo', slot, side, x0: x, x1: x, y: HEAD_Y, radius: 34, headRadius: 15 }],
  };
  const cyc = cycle * period;
  if (cyc < wave.revealAt) {
    drawTelegraph(ctx, wave, wave.targets[0], cyc, false);
  } else if (cyc < wave.hideAt) {
    drawTarget(ctx, wave, wave.targets[0], cyc);
  }
  // drifting crosshair that settles on the marker
  const settle = Math.min(1, cyc / wave.revealAt);
  const driftX = Math.sin(t * 0.0013) * 380;
  const cx = x + driftX * (1 - settle * settle);
  const cy = HEAD_Y + Math.cos(t * 0.0017) * 92 * (1 - settle);
  drawCrosshair(ctx, cx, cy, { recoil: 0, state: 'body', t });
}

export function drawVignette(ctx) {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

export { wavePhaseAt };
