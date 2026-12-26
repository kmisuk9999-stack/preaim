#!/usr/bin/env python3
"""Renders display.html with a full 10-row leaderboard to check the layout at 1280x720."""
import functools, http.server, json, os, socketserver, threading
os.environ.setdefault("LD_LIBRARY_PATH", "/workspace/.local/chromelibs/usr/lib/x86_64-linux-gnu:/workspace/.local/chromelibs2/usr/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

ROOT = os.environ.get("PREAIM_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("PREAIM_OUT") or os.path.join(ROOT, "evidence")
os.makedirs(OUT, exist_ok=True)
CHROME = "/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

handler = functools.partial(Quiet, directory=ROOT)
httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()

entries = []
names = ["ACE", "JR7", "KLM", "NOX", "VEX", "ZED", "QWE", "RTY", "UI0", "P0P"]
scores = [18420, 12980, 11150, 9240, 7600, 6310, 4420, 3310, 2180, 910]
tiers = ["S", "S", "A", "A", "A", "B", "B", "B", "C", "C"]
for i in range(10):
    entries.append({"id": f"seed-{i}", "name": names[i], "score": scores[i], "accuracy": 0.8 - i * 0.06,
                    "avgReactionMs": 240 + i * 22, "avgPreAim": 0.9 - i * 0.05, "bestStreak": 12 - i,
                    "headshots": 6, "hits": 30, "shots": 36, "tier": tiers[i], "sessionMs": 60000,
                    "at": f"2026-12-27T0{min(9, i)}:00:00.000Z"})

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=["--no-sandbox", "--disable-gpu", "--force-device-scale-factor=1"])
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(f"http://127.0.0.1:{port}/display.html", wait_until="load")
    page.evaluate("(entries) => localStorage.setItem('preaim.leaderboard.v1', JSON.stringify({v:1, entries}))", entries)
    page.reload(wait_until="load")
    page.wait_for_timeout(700)
    page.screenshot(path=os.path.join(OUT, "shot-09-display-full.png"))
    rows = page.evaluate("document.querySelectorAll('#board .board-row').length")
    overflow = page.evaluate("(() => { const side = document.querySelector('.display-side'); const board = document.querySelector('.display-board'); return {side: side.scrollHeight - side.clientHeight, board: board.scrollHeight - board.clientHeight}; })()")
    # crop check: is the footer inside the viewport?
    foot = page.evaluate("document.querySelector('.display-foot').getBoundingClientRect().bottom")
    print(json.dumps({"rows": rows, "overflow": overflow, "footerBottom": foot, "errors": errors}))
    b.close()
httpd.shutdown()
