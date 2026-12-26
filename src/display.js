// PREAIM — display.js
// Second-screen booth leaderboard. Talks to the kiosk over BroadcastChannel
// and also reads localStorage, so it keeps working fully offline.

import { Leaderboard, LEADERBOARD_KEY } from './leaderboard.js';
import { formatScore, formatMs, formatClock, SESSION_DEFAULT_MS } from './engine.js';

const CHANNEL_NAME = 'preaim-booth-v1';
const $ = (s) => document.querySelector(s);

const boardEl = $('#board');
const liveName = $('#live-name');
const liveScore = $('#live-score');
const liveBar = $('#live-bar-fill');
const liveMeta = $('#live-meta');
const champName = $('#champ-name');
const champScore = $('#champ-score');
const champMeta = $('#champ-meta');
const countEl = $('#display-count');
const sessionEl = $('#display-session');

function storageOrNull() {
  try { return window.localStorage; } catch { return null; }
}

const leaderboard = new Leaderboard({ storage: storageOrNull(), key: LEADERBOARD_KEY });
let live = { active: false, name: '', score: 0, timeLeftMs: 0, sessionMs: SESSION_DEFAULT_MS };
let lastLiveAt = 0;

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderBoard(entries, total) {
  const list = entries && entries.length ? entries : leaderboard.top(10);
  const n = typeof total === 'number' ? total : leaderboard.size();
  countEl.textContent = `${n} RUN${n === 1 ? '' : 'S'}`;
  if (!list.length) {
    boardEl.innerHTML = '<div class="board-empty">NO RUNS YET — STEP UP AND SET THE PACE</div>';
    return;
  }
  boardEl.innerHTML = list.map((e, i) => `
    <div class="board-row${i === 0 ? ' lead' : ''}">
      <div class="board-rank">${i + 1}</div>
      <div class="board-name">${esc(e.name)}</div>
      <div class="board-score">${formatScore(e.score)}</div>
      <div class="board-stat">${Math.round((e.accuracy || 0) * 100)}%</div>
      <div class="board-stat">${e.avgReactionMs ? `${e.avgReactionMs}ms` : '—'}</div>
      <div class="board-tier" data-tier="${esc(e.tier || 'D')}">${esc(e.tier || 'D')}</div>
    </div>`).join('');
}

function renderChampion() {
  const best = leaderboard.best();
  if (!best) {
    champName.textContent = '— — —';
    champScore.textContent = '0';
    champMeta.textContent = 'NO RUNS YET';
    return;
  }
  champName.textContent = best.name;
  champScore.textContent = formatScore(best.score);
  champMeta.textContent = `${Math.round(best.accuracy * 100)}% ACC · ${best.avgReactionMs ? `${best.avgReactionMs}ms RT` : '— RT'} · TIER ${best.tier}`;
}

function renderLive() {
  if (live.active) {
    liveName.textContent = live.name || 'YOU';
    liveScore.textContent = formatScore(live.score);
    const frac = live.sessionMs ? Math.max(0, Math.min(1, live.timeLeftMs / live.sessionMs)) : 0;
    liveBar.style.width = `${frac * 100}%`;
    liveMeta.textContent = `LV ${live.level || 1} · ${formatClock(live.timeLeftMs)} LEFT`;
  } else {
    liveName.textContent = '— — —';
    liveScore.textContent = '0';
    liveBar.style.width = '0%';
    liveMeta.textContent = 'WAITING FOR THE NEXT CHALLENGER';
  }
}

function renderSession(sessionMs) {
  const s = Math.round((sessionMs || SESSION_DEFAULT_MS) / 1000);
  sessionEl.textContent = `${s}-SECOND RUN · MOUSE ONLY`;
}

renderBoard(leaderboard.top(10));
renderChampion();
renderLive();
renderSession(SESSION_DEFAULT_MS);

// ---- channel ----
let channel = null;
try {
  if ('BroadcastChannel' in window) {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (ev) => {
      const msg = ev.data || {};
      if (msg.type === 'hello') {
        channel.postMessage({ type: 'hello-ack' });
      } else if (msg.type === 'leaderboard') {
        leaderboard.entries = (msg.entries || []).slice(0, 10);
        renderBoard(leaderboard.entries, msg.total);
        renderChampion();
        if (msg.entries && msg.entries.length) countEl.textContent = `${msg.total ?? msg.entries.length} RUN${(msg.total ?? msg.entries.length) === 1 ? '' : 'S'}`;
      } else if (msg.type === 'live') {
        lastLiveAt = performance.now();
        live = {
          active: !!msg.active, name: msg.name || '', score: msg.score || 0,
          timeLeftMs: msg.timeLeftMs || 0, sessionMs: msg.sessionMs || live.sessionMs || SESSION_DEFAULT_MS,
          level: msg.level || live.level || 1,
        };
        renderLive();
      } else if (msg.type === 'settings') {
        renderSession(msg.sessionMs);
      }
    };
    channel.postMessage({ type: 'hello' });
  }
} catch { channel = null; }

// ---- fallbacks: storage events + slow poll ----
window.addEventListener('storage', (e) => {
  if (e.key !== LEADERBOARD_KEY) return;
  leaderboard.entries = leaderboard.load();
  renderBoard(leaderboard.top(10));
  renderChampion();
});

setInterval(() => {
  // Re-read the board if the kiosk wrote while we were not focused.
  const fresh = new Leaderboard({ storage: storageOrNull(), key: LEADERBOARD_KEY });
  if (fresh.size() !== leaderboard.size() || (fresh.best() && leaderboard.best() && fresh.best().score !== leaderboard.best().score)) {
    leaderboard.entries = fresh.entries;
    renderBoard(leaderboard.top(10));
    renderChampion();
  }
  // If the kiosk stopped talking for 6 seconds mid-run, drop the live card.
  if (live.active && performance.now() - lastLiveAt > 6000) {
    live.active = false;
    renderLive();
  }
}, 1000);
