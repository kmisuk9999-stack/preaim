// PREAIM — booth.js
// Kiosk screen state machine (pure reducer). Timers are evaluated from `now`
// so the whole booth flow can be unit-tested without a browser.

import {
  COUNTDOWN_MS, RESULT_HOLD_MS, SESSION_DEFAULT_MS, SESSION_CHOICES_MS, NAME_MAX, sanitizeName,
} from './engine.js';

export const SCREENS = Object.freeze(['attract', 'name', 'countdown', 'play', 'result']);

/** Someone walked up, pressed START, then left before typing initials. */
export const NAME_IDLE_MS = 25000;

export function defaultSettings() {
  return { sessionMs: SESSION_DEFAULT_MS, sound: true, reducedFlash: false };
}

export function sanitizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const sessionMs = SESSION_CHOICES_MS.includes(Number(s.sessionMs)) ? Number(s.sessionMs) : SESSION_DEFAULT_MS;
  return {
    sessionMs,
    sound: s.sound !== false,
    reducedFlash: s.reducedFlash === true,
  };
}

export function createBoothState({ now = 0, settings = null } = {}) {
  return {
    screen: 'attract',
    screenEnteredAt: now,
    lastActivityAt: now,
    playStartedAt: null,
    name: '',
    settings: sanitizeSettings(settings),
    result: null,
  };
}

export function countdownLeft(state, now) {
  if (state.screen !== 'countdown') return 0;
  return Math.max(0, COUNTDOWN_MS - (now - state.screenEnteredAt));
}

export function resultLeft(state, now) {
  if (state.screen !== 'result') return 0;
  return Math.max(0, RESULT_HOLD_MS - (now - state.screenEnteredAt));
}

export function countdownNumber(state, now) {
  const left = countdownLeft(state, now);
  return Math.min(3, Math.max(1, Math.ceil(left / (COUNTDOWN_MS / 3))));
}

function go(state, screen, now, extra = {}) {
  return { ...state, screen, screenEnteredAt: now, lastActivityAt: now, ...extra };
}

/**
 * Reduce one event. Unknown events return the state unchanged.
 * Events (all carry `now` in ms):
 *   START        attract  -> name
 *   NAME_CHAR    name     -> append A–Z/0–9 (auto-confirms on the 3rd char)
 *   NAME_DEL     name     -> remove last char
 *   NAME_SKIP    name     -> countdown (name stays as "YOU" when empty)
 *   NAME_CONFIRM name     -> countdown
 *   RUN_END      play     -> result (with `result`)
 *   PLAY_AGAIN   result   -> countdown
 *   ABORT        any      -> attract
 *   SET_SETTING  any      -> update settings
 *   TICK         countdown/result -> advance when the timer has elapsed
 */
export function boothReduce(state, event) {
  if (!event || typeof event.type !== 'string') return state;
  const now = Number.isFinite(event.now) ? event.now : state.screenEnteredAt;

  switch (event.type) {
    case 'START': {
      if (state.screen !== 'attract') return state;
      return go(state, 'name', now, { name: '' });
    }
    case 'NAME_CHAR': {
      if (state.screen !== 'name') return state;
      const ch = String(event.char || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 1);
      if (!ch) return state;
      if (state.name.length >= NAME_MAX) return state;
      const name = (state.name + ch).slice(0, NAME_MAX);
      if (name.length >= NAME_MAX) {
        return go(state, 'countdown', now, { name, playStartedAt: null });
      }
      return { ...state, name, lastActivityAt: now };
    }
    case 'NAME_DEL': {
      if (state.screen !== 'name') return state;
      return { ...state, name: state.name.slice(0, -1), lastActivityAt: now };
    }
    case 'NAME_SKIP':
    case 'NAME_CONFIRM': {
      if (state.screen !== 'name') return state;
      const name = state.name.length ? sanitizeName(state.name) : 'YOU';
      return go(state, 'countdown', now, { name, playStartedAt: null });
    }
    case 'TICK': {
      if (state.screen === 'countdown' && now - state.screenEnteredAt >= COUNTDOWN_MS) {
        return go(state, 'play', now, { playStartedAt: now, result: null });
      }
      if (state.screen === 'result' && now - state.screenEnteredAt >= RESULT_HOLD_MS) {
        return go(state, 'attract', now, { result: null });
      }
      // An abandoned initials screen must not camp the kiosk forever.
      if (state.screen === 'name' && now - state.lastActivityAt >= NAME_IDLE_MS) {
        return go(state, 'attract', now, { name: '', result: null });
      }
      return state;
    }
    case 'RUN_END': {
      if (state.screen !== 'play') return state;
      return go(state, 'result', now, { result: event.result || null, playStartedAt: null });
    }
    case 'PLAY_AGAIN': {
      if (state.screen !== 'result') return state;
      return go(state, 'countdown', now, { result: null, playStartedAt: null });
    }
    case 'ABORT': {
      return go(state, 'attract', now, { name: '', result: null, playStartedAt: null });
    }
    case 'SET_SETTING': {
      const next = { ...state.settings };
      if (event.key === 'sessionMs') {
        const n = Number(event.value);
        if (!SESSION_CHOICES_MS.includes(n)) return state;
        next.sessionMs = n;
      } else if (event.key === 'sound') {
        next.sound = event.value !== false;
      } else if (event.key === 'reducedFlash') {
        next.reducedFlash = event.value === true;
      } else {
        return state;
      }
      return { ...state, settings: sanitizeSettings(next) };
    }
    default:
      return state;
  }
}
