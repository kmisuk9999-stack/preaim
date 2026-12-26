#!/usr/bin/env python3
"""Local UI verification for the PREAIM prototype.

Serves the prototype over http://127.0.0.1, drives it with the local Playwright
Chromium build, walks the whole booth flow (attract -> name -> countdown -> play
-> result), shoots a wave through the dev hook, opens the second-screen
leaderboard, and writes screenshots into ./evidence/.

Usage: python3 evidence/verify_ui.py
Exit code 0 only if every step succeeded and the page logged no errors.
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading
import time
from datetime import datetime

os.environ.setdefault(
    "LD_LIBRARY_PATH",
    "/workspace/.local/chromelibs/usr/lib/x86_64-linux-gnu:/workspace/.local/chromelibs2/usr/lib/x86_64-linux-gnu",
)

from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = os.environ.get("PREAIM_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("PREAIM_OUT") or os.path.join(ROOT, "evidence")
os.makedirs(OUT, exist_ok=True)
CHROME = "/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(Quiet, directory=ROOT)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def main():
    httpd, port = serve()
    base = f"http://127.0.0.1:{port}"
    report = {"time": datetime.now().isoformat(timespec="seconds"), "base": base, "steps": [], "console_errors": [], "page_errors": []}

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=CHROME,
            headless=True,
            args=["--no-sandbox", "--disable-gpu", "--force-device-scale-factor=1", "--autoplay-policy=no-user-gesture-required"],
        )
        ctx = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("console", lambda m: report["console_errors"].append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: report["page_errors"].append(str(e)))

        def shot(name):
            path = os.path.join(OUT, name)
            page.screenshot(path=path)
            report["steps"].append({"shot": name, "at": datetime.now().isoformat(timespec="seconds")})

        # 1) attract
        page.goto(f"{base}/index.html?dev=1", wait_until="load")
        page.wait_for_timeout(700)
        screen = page.evaluate("window.__PREAIM_DEV__.booth.screen")
        assert screen == "attract", f"expected attract, got {screen}"
        shot("shot-01-attract.png")

        # 2) name screen
        page.mouse.click(640, 400)
        page.wait_for_timeout(300)
        assert page.evaluate("window.__PREAIM_DEV__.booth.screen") == "name"
        for ch in ["J", "R"]:
            page.get_by_role("button", name=ch, exact=True).first.click()
            page.wait_for_timeout(120)
        assert page.evaluate("window.__PREAIM_DEV__.booth.name") == "JR"
        shot("shot-02-name.png")
        page.get_by_role("button", name="E", exact=True).first.click()
        page.wait_for_timeout(250)
        assert page.evaluate("window.__PREAIM_DEV__.booth.screen") == "countdown"
        names = page.evaluate("window.__PREAIM_DEV__.booth.name")
        assert names == "JRE", names
        shot("shot-03-countdown.png")

        # 3) play: wait for the first telegraph, pre-aim, shoot on the peek
        page.wait_for_function("window.__PREAIM_DEV__.booth.screen === 'play'", timeout=8000)
        page.wait_for_function(
            "(() => { const d = window.__PREAIM_DEV__; const c = d.currentWave(); return c && d.wavePhaseAt(c.wave, d.game.elapsed) === 'telegraph'; })()",
            timeout=6000,
        )
        tl = page.evaluate(
            "(() => { const d = window.__PREAIM_DEV__; const c = d.currentWave(); const t = c.wave.targets[0]; d.setCrosshair(t.x0, t.y0 || t.y); return {x: t.x0, y: t.y, r: t.radius, kind: c.wave.kind, level: c.wave.level}; })()"
        )
        report["steps"].append({"telegraph": tl})
        page.wait_for_timeout(120)
        shot("shot-04a-telegraph.png")

        page.wait_for_function(
            "(() => { const d = window.__PREAIM_DEV__; const c = d.currentWave(); return c && d.wavePhaseAt(c.wave, d.game.elapsed) === 'peek'; })()",
            timeout=6000,
        )
        page.wait_for_timeout(70)
        shot("shot-04b-peek.png")
        hit = page.evaluate(
            """(() => {
              const d = window.__PREAIM_DEV__;
              const c = d.currentWave();
              const t = c.wave.targets[0];
              const pos = d.targetPositionAt(c.wave, t, d.game.elapsed);
              d.setCrosshair(pos.x, pos.y);
              d.shoot();
              return {score: d.game.score, hits: d.game.hits, streak: d.game.streak, lastRT: d.game.lastReactionMs,
                      popups: d.game.popups.slice(-2).map(p => p.text)};
            })()"""
        )
        report["steps"].append({"firstShot": hit})
        assert hit["hits"] == 1, hit
        page.wait_for_timeout(140)
        shot("shot-04c-hit.png")

        # 4) let a couple more telegraphs pass, pre-fire once on purpose to capture the penalty
        page.wait_for_function(
            "(() => { const d = window.__PREAIM_DEV__; const c = d.currentWave(); return c && d.wavePhaseAt(c.wave, d.game.elapsed) === 'telegraph' && c.wave.telegraphAt > 100; })()",
            timeout=8000,
        )
        page.wait_for_timeout(120)
        early = page.evaluate(
            "(() => { const d = window.__PREAIM_DEV__; d.setCrosshair(640, 352); d.shoot(); return {early: d.game.early, streak: d.game.streak}; })()"
        )
        report["steps"].append({"prefire": early})
        assert early["early"] >= 1, early
        page.wait_for_timeout(100)
        shot("shot-04d-prefire.png")

        # 5) force the run to end -> result screen
        page.evaluate("(() => { const d = window.__PREAIM_DEV__; d.game.score += 2400; d.game.startedAt = performance.now() - d.game.sessionMs + 120; })()")
        page.wait_for_function("window.__PREAIM_DEV__.booth.screen === 'result'", timeout=6000)
        page.wait_for_timeout(1300)
        res = page.evaluate(
            "(() => { const d = window.__PREAIM_DEV__; const r = d.booth.result; return {score: r.score, tier: r.tier, rank: r.rank, isBest: r.isBest, accuracy: r.accuracy, best: r.best, lbSize: d.leaderboard.size(), lbBest: d.leaderboard.best()}; })()"
        )
        report["steps"].append({"result": res})
        assert res["lbSize"] == 1 and res["rank"] == 1 and res["isBest"] is True, res
        shot("shot-05-result.png")

        # 6) operator panel
        page.keyboard.press("o")
        page.wait_for_timeout(200)
        assert page.evaluate("document.getElementById('operator').classList.contains('open')")
        shot("shot-06-operator.png")
        page.keyboard.press("o")

        # 7) second-screen leaderboard (same context => same localStorage + BroadcastChannel)
        disc = ctx.new_page()
        page.on("console", lambda m: report["console_errors"].append("kiosk: " + m.text) if m.type == "error" else None)
        disc.on("console", lambda m: report["console_errors"].append("display: " + m.text) if m.type == "error" else None)
        disc.on("pageerror", lambda e: report["page_errors"].append("display: " + str(e)))
        disc.goto(f"{base}/display.html", wait_until="load")
        disc.wait_for_timeout(900)
        board = disc.evaluate("document.querySelectorAll('#board .board-row').length")
        champ = disc.evaluate("document.getElementById('champ-name').textContent")
        report["steps"].append({"displayRows": board, "champion": champ})
        assert board == 1, board
        assert champ == "JRE", champ
        disc.set_viewport_size({"width": 1280, "height": 720})
        disc.screenshot(path=os.path.join(OUT, "shot-07-display.png"))
        report["steps"].append({"shot": "shot-07-display.png"})

        # 8) live broadcast: replay a run and watch the display update "NOW PLAYING"
        page.keyboard.press("Enter")  # PLAY AGAIN from result (result -> countdown)
        page.wait_for_function("window.__PREAIM_DEV__.booth.screen === 'play'", timeout=8000)
        page.wait_for_timeout(600)
        live_name = disc.evaluate("document.getElementById('live-name').textContent")
        live_score = disc.evaluate("document.getElementById('live-score').textContent")
        report["steps"].append({"displayLiveName": live_name, "displayLiveScore": live_score})
        assert live_name == "JRE", live_name
        disc.screenshot(path=os.path.join(OUT, "shot-08-display-live.png"))
        report["steps"].append({"shot": "shot-08-display-live.png"})

        browser.close()

    httpd.shutdown()
    report["ok"] = not report["console_errors"] and not report["page_errors"]
    with open(os.path.join(OUT, "verify-ui-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
