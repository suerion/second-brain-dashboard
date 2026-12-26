"""Opt-in Chromium tests. Use only a temporary loopback Worker and synthetic input."""
import os
import signal
import socket
import subprocess
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


def exercise(origin):
    requests, errors, external = [], [], []
    fault = {}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
        page = browser.new_page(viewport={"width": 1380, "height": 940}, service_workers="block")
        page.set_default_timeout(5000)
        page.on("pageerror", lambda error: errors.append(str(error)))

        def intercept(route):
            request = route.request
            if not request.url.startswith(origin + "/"):
                external.append(request.method)
                route.abort()
                return
            path = request.url[len(origin):]
            requests.append((request.method, path))
            if path in fault:
                route.fulfill(**fault[path])
            else:
                route.continue_()

        def button(name):
            return page.get_by_role("button", name=name, exact=True)

        def fit():
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert page.evaluate("Array.from(document.querySelectorAll('dialog[open]')).every(d=>d.scrollWidth<=d.clientWidth)")

        page.route("**/*", intercept)
        alert = page.get_by_role("alert")
        for code, media, body in [(404, "text/html", "<html>PRIVATE</html>"),
                                  (200, "text/html", "<html>PRIVATE</html>"),
                                  (200, "application/json", "{PRIVATE"),
                                  (200, "application/json", ""),
                                  (200, "application/json", "{}"),
                                  (403, "application/json", "{}"),
                                  (503, "application/json", "{}")]:
            fault["/api/overview"] = dict(status=code, content_type=media, body=body)
            page.goto(origin)
            expect(alert).to_contain_text("GET /api/overview · HTTP "+str(code)+" · "+media)
            assert "PRIVATE" not in alert.inner_text() and "Unexpected" not in alert.inner_text()
            expect(page.locator("em").first).to_have_text("?")
            expect(page.get_by_text("Mock · Simulation", exact=True)).to_be_visible()
            fit()
        fault.clear()
        button("Ansicht neu laden").click()
        expect(page.locator("em").first).to_have_text("0")
        assert not any(m == "POST" for m, _ in requests)
        print("P-003: seven injected responses, isolated panels, explicit read-only reload", flush=True)

        page.locator("#new").click()
        kind = page.get_by_label("Auftragsart")
        expect(kind).to_have_value("template")
        kind.select_option("groq")
        title = page.get_by_label("Titel · bleibt lokal")
        text = page.get_by_label("Auftrag und gewünschtes Ergebnis")
        title.fill("Luna – drei Ideen")
        text.fill("ä"*1001)
        expect(button("Auftrag erstellen")).to_be_disabled()
        text.fill("Sortiere drei Ideen für eine fiktive Ausstellung.\n<img src=x onerror=alert(1)>")
        button("Auftrag erstellen").click()
        dialog = page.locator("dialog")
        expect(dialog).to_contain_text("Freigabe offen")
        assert page.locator("img").count() == 0
        assert not any(p.endswith("/run") for _, p in requests)
        button("Freigeben").click()
        expect(button("Groq-Test einmal starten")).to_be_visible()
        button("Bearbeiten · Freigabe verwerfen").click()
        text.fill("Ordne drei fiktive Ausstellungen nach Thema.")
        button("Version speichern").click()
        expect(dialog).to_contain_text("Version 2")
        expect(button("Groq-Test einmal starten")).to_have_count(0)
        button("Freigeben").click()
        button("Groq-Test einmal starten").click()
        expect(dialog).to_contain_text("Lokale Testantwort")
        with page.expect_download() as download:
            page.get_by_text("Markdown · Ungeprüft ↓").click()
        md = download.value.path().read_text()
        assert "Ungeprüft" in md and "Europe/Vienna" in md and "Eingabe" in md
        assert download.value.suggested_filename.startswith("sandbox-")
        button("Annehmen").click()
        expect(dialog).to_contain_text("Angenommen")
        button("Schließen").click()
        page.reload()
        expect(page.get_by_text("Luna – drei Ideen", exact=False).first).to_be_visible()
        assert sum(p.endswith("/run") for _, p in requests) == 1
        fit()
        page.screenshot(path="exports/dashboard.png", full_page=True)
        button("Nutzung & Kosten").click()
        expect(page.locator("#content")).to_contain_text("Cloudflare Workers")
        expect(page.locator("#content")).to_contain_text("Testantwort")
        expect(page.locator("#content")).to_contain_text("1 Versuch ·")
        expect(page.locator("#content")).not_to_contain_text("1 Versuche")
        expect(button("Sperre prüfen")).to_have_count(0)
        fit()
        page.screenshot(path="exports/verbrauch.png", full_page=True)
        print("Desktop: default, byte limit, text rendering, revision, consent, run, export, review, persistence, usage", flush=True)

        page.set_viewport_size({"width": 375, "height": 812})
        fit()
        page.locator("#new").click()
        expect(kind).to_have_value("template")
        fit()
        button("Auftrag erstellen").click()
        button("Freigeben").click()
        button("Mock starten").click()
        expect(dialog).to_contain_text("Orion hat 80 %")
        fit()
        page.screenshot(path="exports/mobil.png")
        button("Verwerfen").click()
        expect(dialog).to_contain_text("Verworfen")
        button("Schließen").click()
        button("Übersicht").click()
        expect(page.locator("em").first).to_have_text("2")
        fit()
        print("Mobile: mock template, consent, run, review, no horizontal overflow", flush=True)

        fault["/api/usage"] = dict(status=404, content_type="text/html", body="<html></html>")
        page.reload()
        expect(alert).to_contain_text("/api/usage")
        page.locator("#new").click()
        button("Auftrag erstellen").click()
        expect(dialog).to_contain_text("Nutzung unbekannt")
        expect(button("Freigeben")).to_have_count(0)
        button("Schließen").click()
        fault.clear()
        button("Aufträge").click()
        pending = page.locator("#content .row").filter(has_text="Freigabe offen").first
        pending.click()
        expect(dialog).to_contain_text("Tagesbudget · 500 / 20000")
        expect(button("Freigeben")).to_be_visible()
        button("Schließen").click()
        fault["/api/usage"] = dict(status=503, content_type="application/json", body="{}")
        pending.click()
        expect(dialog).to_contain_text("Nutzung unbekannt")
        expect(button("Freigeben")).to_have_count(0)
        button("Schließen").click()
        fault.clear()
        print("O2/O5: task-list details refresh usage and fail closed, singular counts", flush=True)
        fault["/api/tasks"] = dict(status=503, content_type="text/html", body="PRIVATE")
        page.locator("#new").click()
        before = requests.count(("POST", "/api/tasks"))
        button("Auftrag erstellen").click()
        expect(alert).to_contain_text("POST /api/tasks")
        fault.clear()
        button("Ansicht neu laden").click()
        expect(page.locator("em").first).to_have_text("3")
        assert requests.count(("POST", "/api/tasks")) == before+1
        fault["/api/providers"] = dict(status=503, content_type="application/json", body="{}")
        page.reload()
        expect(alert).to_contain_text("GET /api/providers")
        expect(page.locator("#new")).to_be_disabled()
        expect(page.locator("em").first).to_have_text("3")
        fault.clear()
        fault["/api/overview"] = dict(status=401, content_type="text/html", body="PRIVATE")
        fault["/login"] = dict(status=200, content_type="text/html", body="Anmeldung")
        page.reload()
        page.wait_for_url(origin + "/login")
        expect(page.locator("body")).to_have_text("Anmeldung")
        assert not errors, errors
        assert not external, external
        print("Safety: missing usage blocks approval, no POST retry, zero external requests or page errors", flush=True)
        browser.close()


if __name__ == "__main__":
    Path("exports").mkdir(exist_ok=True)
    Path(".wrangler").mkdir(exist_ok=True)
    with TemporaryDirectory(dir=".wrangler") as state:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = str(sock.getsockname()[1])
        address = "http://127.0.0.1:"+port
        worker = subprocess.Popen([
            "node_modules/.bin/wrangler", "dev", "--config", "wrangler.local.jsonc", "--local",
            "--ip", "127.0.0.1", "--port", port, "--inspector-port", "0", "--persist-to", state,
            "--no-show-interactive-dev-session"], start_new_session=True, stdout=subprocess.DEVNULL,
            env={**os.environ, "WRANGLER_SEND_METRICS": "false"})
        try:
            for _ in range(120):
                if worker.poll() is not None:
                    raise RuntimeError("Wrangler exited")
                try:
                    with urlopen(address+"/api/overview", timeout=1) as response:
                        assert response.status == 200
                    break
                except OSError:
                    time.sleep(.15)
            else:
                raise RuntimeError("Wrangler timeout")
            exercise(address)
        finally:
            if worker.poll() is None:
                os.killpg(worker.pid, signal.SIGTERM)
                worker.wait(timeout=10)
