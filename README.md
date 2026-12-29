# PREAIM — The 60-Second Crosshair Discipline Test

**Booth-ready mini game for the Cloud9 x JetBrains: Sky's The Limit Hackathon 2026 — Category 3 (Event Mini Game).**

A fan walks up to a laptop or kiosk, clicks anywhere, types three initials, and gets 60 seconds
against the one skill every FPS coach talks about and no aim trainer scores: **crosshair placement
before the fight**. A mark appears where an enemy will peek. You put the crosshair there — the
bracket turns green and says **LOCKED** — then, and only then, the head pops out. Shoot too early
and you get a **PRE-FIRE ✕** and lose the streak. After four escalating levels (SINGLE → QUICK →
DOUBLE → SWING, each announced by a LEVEL banner) you get a tier, a skill breakdown, and a place
on the booth's live leaderboard — which also runs on a second screen, fully offline.

- Static site only: two HTML pages, ES modules, Canvas 2D, WebAudio. **Zero dependencies, zero network calls, zero external assets** (original art drawn in code, original synth sound).
- Runs from any static host or a local folder served by `python3 -m http.server`.
- Mouse-only, no tutorial, session < 3 minutes, resets itself for the next fan.

## Live

- **Kiosk (player screen):** https://preaim.pages.dev/
- **Booth display (second screen):** https://preaim.pages.dev/display (Cloudflare Pages redirects `/display.html` here)
- **Operator panel:** https://preaim.pages.dev/?operator=1 (shows the operator button; press `O` or click it)

The booth display syncs with the kiosk in the same browser on the same machine (no network, no
server, no account). Hosted on Cloudflare Pages.

## Screenshots

| Attract screen | Initials | Countdown |
| --- | --- | --- |
| ![Attract screen](evidence/shot-01-attract.png) | ![Initials keypad](evidence/shot-02-name.png) | ![Get ready countdown](evidence/shot-03-countdown.png) |
| **Telegraph — PRE-AIM** | **Peek** | **Hit — HEADSHOT +338** |
| ![Telegraph bracket](evidence/shot-04a-telegraph.png) | ![Target peeking](evidence/shot-04b-peek.png) | ![Headshot](evidence/shot-04c-hit.png) |
| **PRE-FIRE penalty** | **Result card** | **Operator panel** |
| ![Pre-fire penalty](evidence/shot-04d-prefire.png) | ![Result card](evidence/shot-05-result.png) | ![Operator panel](evidence/shot-06-operator.png) |
| **Booth display — leaderboard** | **Booth display — live NOW PLAYING** | **Booth display — full board** |
| ![Booth display](evidence/shot-07-display.png) | ![Display live](evidence/shot-08-display-live.png) | ![Display full board](evidence/shot-09-display-full.png) |

## Run it

```bash
python3 -m http.server 8080
# kiosk (player) screen:  http://localhost:8080/index.html
# booth display screen:   http://localhost:8080/display.html     (second monitor)
# operator panel:         http://localhost:8080/index.html?operator=1   (or press O)
```

For a booth: full-screen the kiosk on the player screen, open `display.html` full-screen on the
big screen, and use the operator panel (⚙ / **O**) to set the session length (30/45/60/90 s),
mute sound, enable reduced flash/shake, open the display, export the leaderboard as CSV, or clear it
between days. Settings and the leaderboard live in `localStorage`; the display talks to the kiosk
over `BroadcastChannel` (same browser, same machine — no Wi-Fi needed).

## How a run works

| | |
| --- | --- |
| Attract | Wordmark, 3-step rule strip, today's champion. Click anywhere to start. |
| Initials | 3-character arcade keypad (A–Z). `PLAY ▶` skips to `YOU`. An abandoned screen returns to attract after 25 s. |
| Countdown | GET READY + 3-2-1 with the rule strip: aim at the marker → click when the head pops → don't pre-fire. |
| Play | 60 s (default), four 15 s levels: **LV1 SINGLE** → **LV2 QUICK** → **LV3 DOUBLE** (two peeks, two shots) → **LV4 SWING** (a strafing target you have to track). Each level opens with a banner. The marker turns green **LOCKED** while the crosshair rests on it. Hits get hit-stop, a zoom punch, a burst ring, muzzle flash and particles. |
| Result | Score counts up to its final value, tier stamp, today's rank, accuracy, average reaction, pre-aim %, best streak, headshots, pre-fires, escapes. `PLAY AGAIN ▶` or auto-reset in 15 s. |

`Esc` aborts to attract at any time (booth staff escape hatch); `O` (or `?operator=1`) opens the operator panel.

### Scoring

Per hit (clamped 0–1 each, streak multiplier 1.00 → 1.25 → 1.50 → 1.75 → 2.00):

```
points = round( (100 + 100 × pre-aim + 100 × reaction + 50 × headshot) × multiplier )
pre-aim  = 1 − (crosshair-to-head distance at reveal ÷ 6 × radius)     ← the core skill
reaction = 1 − (reaction ms − 150) ÷ (peek window − 150)
headshot = click lands inside 45% of the head radius
streak   = consecutive hits; a miss, a pre-fire or an escape resets it
```

Tiers: **S APEX** ≥ 12,000 · **A VANGUARD** ≥ 6,000 · **B DUELIST** ≥ 2,200 · **C ROOKIE** ≥ 800 · **D RECRUIT**.
The thresholds were calibrated with the built-in bot simulator (`simulateRun` in `src/engine.js`)
across skill bands: expert ≈ 16,000 (S), sharp ≈ 7,600 (A), average ≈ 3,200 (B), rookie ≈ 1,100 (C), first-timer ≈ 500 (D).

## Files

| File | What it is |
| --- | --- |
| `index.html` / `display.html` | Kiosk and booth-display pages (no inline JS; ES modules only) |
| `src/engine.js` | Pure game logic: seeded RNG, wave scheduler, 4 levels, pre-aim lock check, scoring, ranks, formatting, bot simulator |
| `src/leaderboard.js` | Pure leaderboard model with injectable storage (localStorage in the browser, memory in tests), CSV export, validation |
| `src/booth.js` | Pure kiosk state machine: attract → name → countdown → play → result → attract (auto-reset, 25 s idle return from initials) |
| `src/render.js` | All Canvas 2D drawing: range, pillars, telegraph brackets (PRE-AIM → LOCKED), enemy bot, crosshair, muzzle flash, bursts, level banner, HUD, effects |
| `src/audio.js` | WebAudio synthesis for every sound (no audio files) |
| `src/main.js` | Kiosk wiring: loop, pointer input, keypad, operator panel, broadcast |
| `src/display.js` | Second-screen leaderboard (BroadcastChannel + localStorage fallback) |
| `src/styles.css` | Kiosk + display + operator styling (system fonts only, scales with viewport) |
| `tests/*.test.mjs` | 38 unit/integration tests (Node's built-in test runner, no dependencies) |
| `evidence/` | Screenshots, UI verification report, test output, verification scripts |
| `.junie/guidelines.md` | Project guidelines for JetBrains Junie (AI coding agent) |

## Test and verify

```bash
node --test tests/*.test.mjs          # 38 tests, 0 failures (Node 22+)
python3 evidence/verify_ui.py         # headless Chromium walk-through; writes screenshots + report
python3 evidence/verify_display_full.py  # 10-row leaderboard layout check at 1280×720
# both python scripts accept PREAIM_ROOT=<dir> to verify a built bundle (e.g. ../dist)
```

`evidence/test-output.txt` holds the last test run; `evidence/verify-ui-report.json` holds the
step-by-step UI verification (attract → name → countdown → telegraph → peek → hit → pre-fire →
result → operator → display → live "now playing").

## What the rules ask for (Submission Specifics checklist)

| Rule requirement | Where it is covered |
| --- | --- |
| Complete playable loop: start → play → clear ending/score screen | attract → initials → countdown → play → result card with tier + stats |
| Fast & engaging, under 3 minutes, high replayability | 60 s default (30/45/60/90 s operator options), 4 levels, seeded variation every run |
| Intuitive, simple controls, no tutorial | mouse only; 3-step strip on attract + countdown; first marker appears 0.8 s in |
| Booth-ready: resets cleanly, responsive under sustained use | 15 s auto-reset to attract; stateless runs; no allocations in draw path; 60 fps canvas |
| Showcase a useful gamer skill | pre-aim / crosshair discipline, reaction time, trigger discipline, tracking (SWING) |
| Local live leaderboard on a second monitor, offline | `display.html` over BroadcastChannel + localStorage; top 10, live "now playing", champion card |
| Original names, artwork, assets | everything drawn/synthesised in code; no Riot/Cloud9/JetBrains trademarks, no third-party music |
| Public repo + open-source license + demo video + write-ups | LICENSE (MIT) at the repository root; demo video and Devpost write-ups on the Devpost project page |

## JetBrains tool note

The rules require the project to be built with at least one JetBrains tool (IDE, Air, or Junie) and
encourage committing `.idea`, `.junie` or `.air` folders as evidence. This repository ships
`.junie/guidelines.md` — the product contract (no dependencies, no network, pure engine, test
gates) handed to the JetBrains AI coding agent Junie so it can work on the repo directly.

The AI workflow write-up is in [AI_SHOWCASE.md](AI_SHOWCASE.md).

## License

MIT — see `LICENSE`.
