# PREAIM: a written contract, an AI build assistant, and a booth game in two days

PREAIM is a 60-second booth game for the Cloud9 x JetBrains: Sky's The Limit Hackathon 2026, Category 3 (Event Mini Game). A fan walks up to a laptop, types three initials and plays. The game scores the one skill every FPS coach talks about and no aim trainer measures: where the crosshair already is before the enemy peeks.

**The problem.** One person had two days to ship a game with a scoring engine, four levels, a booth state machine, an offline second-screen leaderboard, 38 automated tests, a live deployment and a demo video. The hard part is not typing code. It is keeping every decision consistent: scoring, flow, no dependencies, no network, original art.

**The setup: a contract before code.** Before the first module was written, the product contract went into `.junie/guidelines.md`, the file the JetBrains Junie AI coding agent reads before it touches the repository. It states what no change may break: zero dependencies and zero network, two HTML pages, mouse only, no tutorial, a 15-second auto-reset for the next fan, original IP and fair scoring. It sets the architecture: a pure engine with a seeded RNG, a pure booth reducer, a pure leaderboard model with injected storage, and drawing kept apart from state. It also lists the gates a change has to pass: `node --test tests/*.test.mjs` (38 tests), a headless UI walkthrough, and a 10-row display layout check. If scoring changes, the tier thresholds are recalibrated by simulation.

**What the AI did, and what it did not.** Claude (Anthropic) worked as the build assistant: it helped design and implement the scoring and the wave scheduler, wrote the 38 tests and the headless verification scripts, and drafted the documentation. The product calls stayed with the human. The skill being scored (pre-aim), the penalty (PRE-FIRE), the four levels, the tier names and the booth flow were decided first and written into the guidelines, so the agent had a line to work inside instead of a wish list.

**What that bought us.** Measured, not claimed:

- 38 tests passing, 0 failing (RNG determinism, wave invariants, scoring boundaries, the combo ladder, leaderboard validation and CSV, the booth state machine with its auto-reset and idle return).
- Tier thresholds calibrated by a synthetic-player simulator run through the real scheduler and scorer: expert ≈ 16,000 (S), sharp ≈ 7,600 (A), average ≈ 3,200 (B), rookie ≈ 1,100 (C), first-timer ≈ 500 (D).
- A scripted headless Chromium walkthrough from attract screen to result card, operator panel and live second screen, with zero console errors, run both locally and against the live site.
- A 1:22 demo video showing a real 60-second run (20,838 points, S tier) at https://youtu.be/cIpO9HxD2U4, and the static build live at https://preaim.pages.dev.

**Why Junie fits this repository.** The guidelines file is not paperwork. It is the contract any Junie session starts from: the same product rules, the same architecture boundaries, the same three test gates, and the rule that a scoring change forces a recalibration. The repository ships it at the root, so an agent session in JetBrains IDEs begins with the taste already written down.

**What we would tell another builder.** Give the agent a contract, not a wish. The guidelines file is where taste lives; the agent is fast once the line is drawn. Line drawn, agent unleashed.
