# PREAIM — project guidelines for JetBrains Junie

You are working on **PREAIM**, a static, offline booth mini game (Cloud9 x JetBrains: Sky's The
Limit Hackathon 2026, Category 3 — Event Mini Game). These guidelines are the rules for any change
you make in this repository.

## Product contract (do not break)

1. **No dependencies, no network.** No npm packages, no CDN, no fetch/XHR/WebSocket, no external
   fonts, images, audio or video. Everything is Canvas 2D + WebAudio + CSS. The booth runs offline.
2. **Two pages only:** `index.html` (kiosk) and `display.html` (second-screen leaderboard).
   They talk through `BroadcastChannel('preaim-booth-v1')` and `localStorage`.
3. **Mouse only.** No keyboard is required to play (keyboard shortcuts are optional extras).
4. **Session < 3 minutes, no tutorial.** Default 60 s (operator can pick 30/45/60/90 s). The rule
   strip "AIM AT THE MARKER → CLICK WHEN THE HEAD POPS → NO PRE-FIRE" is the whole tutorial.
5. **Booth-safe.** The result screen auto-resets to attract after 15 s. Every run is independent.
   The kiosk must never throw on a bad localStorage value or a missing BroadcastChannel.
6. **Original IP only.** No Riot Games / Cloud9 / JetBrains names, logos, weapons, maps, sounds or
   characters. The enemy bot is an original geometric silhouette; sounds are synthesised.
7. **Fair scoring.** The player's skill decides the score; the seeded RNG only chooses target
   positions/kinds. Do not add randomness that changes points for the same performance.

## Architecture rules

- `src/engine.js` — **pure**: no DOM, no timers, no `Math.random`, no `Date`. All randomness goes
  through `mulberry32(seed)`. Any new rule (scoring, level, wave kind) goes here first with tests.
- `src/leaderboard.js` — **pure** model; storage is injected (`localStorage` in the browser,
  an in-memory stub in tests). Keep `normalizeEntry` defensive: bad rows are dropped, never thrown.
- `src/booth.js` — **pure reducer**: `boothReduce(state, event)`; timers are derived from `now`.
  Screen changes only happen through events (START, NAME_CHAR, NAME_DEL, NAME_SKIP, NAME_CONFIRM,
  RUN_END, PLAY_AGAIN, ABORT, SET_SETTING, TICK).
- `src/render.js` — drawing only (takes a 2D context + state). Never mutate game state here.
- `src/main.js` — wiring only: loop, pointer input, DOM screens, operator panel, broadcast.
- `src/audio.js` — all sound is WebAudio synthesis; respect the `enabled` flag.
- Keep the 1280×720 logical canvas; scale with CSS (`#viewport { --u: min(1vw, 1.77778vh) }`).

## Style

- ES modules, 2-space indent, single quotes, semicolons, `const` by default.
- No `innerHTML` with user text — use `escapeHtml` (display.js) or `textContent`.
- Comments only where the reason is not obvious from the code.

## Before you say a change is done

```bash
node --test tests/*.test.mjs          # must be 38+ pass, 0 fail
python3 evidence/verify_ui.py         # must print "ok": true (no console/page errors)
python3 evidence/verify_display_full.py  # display fits 1280x720 with 10 rows (overflow 0)
```

If you change scoring or level numbers, re-run the bot calibration print-out and adjust the
`RANKS` thresholds so the S/A/B/C/D bands still separate expert / sharp / average / rookie /
first-timer profiles, then update `tests/engine.test.mjs` accordingly.
