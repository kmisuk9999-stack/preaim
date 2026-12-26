// PREAIM — leaderboard.js
// Pure leaderboard model with an injectable storage (localStorage in the browser,
// an in-memory object in tests). Booth-safe: works offline, no network.

export const LEADERBOARD_KEY = 'preaim.leaderboard.v1';
export const LEADERBOARD_MAX = 250;

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Clean and validate one entry coming from the outside world (storage). */
export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const score = Number(raw.score);
  if (!isFiniteNumber(score) || score < 0) return null;
  const at = typeof raw.at === 'string' && !Number.isNaN(Date.parse(raw.at)) ? raw.at : new Date(0).toISOString();
  const name = typeof raw.name === 'string' && raw.name.length > 0 ? raw.name.slice(0, 3).toUpperCase() : 'YOU';
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : `${at}-${Math.round(score)}`,
    name,
    score: Math.round(score),
    accuracy: Number.isFinite(Number(raw.accuracy)) ? Math.min(1, Math.max(0, Number(raw.accuracy))) : 0,
    avgReactionMs: Number.isFinite(Number(raw.avgReactionMs)) ? Math.round(Number(raw.avgReactionMs)) : null,
    avgPreAim: Number.isFinite(Number(raw.avgPreAim)) ? Math.min(1, Math.max(0, Number(raw.avgPreAim))) : 0,
    bestStreak: Number.isFinite(Number(raw.bestStreak)) ? Math.max(0, Math.round(Number(raw.bestStreak))) : 0,
    headshots: Number.isFinite(Number(raw.headshots)) ? Math.max(0, Math.round(Number(raw.headshots))) : 0,
    hits: Number.isFinite(Number(raw.hits)) ? Math.max(0, Math.round(Number(raw.hits))) : 0,
    shots: Number.isFinite(Number(raw.shots)) ? Math.max(0, Math.round(Number(raw.shots))) : 0,
    tier: typeof raw.tier === 'string' && raw.tier ? raw.tier.slice(0, 2) : 'D',
    sessionMs: Number.isFinite(Number(raw.sessionMs)) ? Math.round(Number(raw.sessionMs)) : 60000,
    at,
  };
}

/** Higher score first; ties go to the earlier run. */
export function compareEntries(a, b) {
  if (b.score !== a.score) return b.score - a.score;
  const ta = Date.parse(a.at);
  const tb = Date.parse(b.at);
  if (ta !== tb) return ta - tb;
  return String(a.id).localeCompare(String(b.id));
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
}

export class Leaderboard {
  constructor({ storage = null, key = LEADERBOARD_KEY, max = LEADERBOARD_MAX } = {}) {
    this.storage = storage || memoryStorage();
    this.key = key;
    this.max = max;
    this.entries = this.load();
  }

  load() {
    let raw = null;
    try {
      raw = this.storage.getItem(this.key);
    } catch {
      raw = null;
    }
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.entries) ? parsed.entries : [];
      const seen = new Set();
      const out = [];
      for (const item of list) {
        const e = normalizeEntry(item);
        if (!e) continue;
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        out.push(e);
      }
      out.sort(compareEntries);
      return out.slice(0, this.max);
    } catch {
      return [];
    }
  }

  save() {
    try {
      this.storage.setItem(this.key, JSON.stringify({ v: 1, entries: this.entries }));
      return true;
    } catch {
      return false;
    }
  }

  /** Adds a run; returns { entry, rank (1-based), isBest, best }. */
  add(input) {
    const entry = normalizeEntry(input);
    if (!entry) return null;
    const previousBest = this.entries.length ? this.entries[0].score : -1;
    this.entries.push(entry);
    this.entries.sort(compareEntries);
    if (this.entries.length > this.max) this.entries.length = this.max;
    const rank = this.entries.findIndex((e) => e.id === entry.id) + 1;
    this.save();
    return { entry, rank, isBest: entry.score > previousBest, best: this.entries[0] ? this.entries[0].score : entry.score };
  }

  top(n = 10) {
    return this.entries.slice(0, n);
  }

  best() {
    return this.entries[0] || null;
  }

  rankOf(score) {
    let r = 0;
    for (const e of this.entries) {
      if (e.score >= score) r += 1;
      else break;
    }
    return r + 1; // place this score would take
  }

  size() {
    return this.entries.length;
  }

  clear() {
    this.entries = [];
    try {
      this.storage.removeItem(this.key);
    } catch {
      // ignore
    }
  }

  toCSV() {
    const head = 'rank,id,name,score,accuracy,avgReactionMs,avgPreAim,bestStreak,headshots,hits,shots,tier,sessionMs,at';
    const rows = this.entries.map((e, i) => [
      i + 1, e.id, e.name, e.score,
      (e.accuracy ?? 0).toFixed(3), e.avgReactionMs ?? '', (e.avgPreAim ?? 0).toFixed(3),
      e.bestStreak, e.headshots, e.hits, e.shots, e.tier, e.sessionMs, e.at,
    ].join(','));
    return [head, ...rows].join('\n');
  }
}

/** Build a leaderboard entry from a finished run's stats. */
export function buildEntry({ name, stats, at = new Date().toISOString(), id = null }) {
  return normalizeEntry({
    id: id || `run-${Date.parse(at)}-${Math.floor(Math.random() * 1e6)}`,
    name,
    score: stats.score,
    accuracy: stats.accuracy,
    avgReactionMs: stats.avgReactionMs,
    avgPreAim: stats.avgPreAim,
    bestStreak: stats.bestStreak,
    headshots: stats.headshots,
    hits: stats.hits,
    shots: stats.shots,
    tier: stats.tier,
    sessionMs: stats.sessionMs,
    at,
  });
}
