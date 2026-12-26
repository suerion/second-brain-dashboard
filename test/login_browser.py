"""Route all Chromium traffic to the Node fixture or a fake GitHub page."""
import json
import sys
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

origin = sys.argv[1]
github = "https://github.com/login/oauth/authorize"


def intercept(route):
    request = route.request
    headers = request.all_headers()
    if request.url.startswith(github + "?"):
        assert request.method == "GET"
        assert "cookie" not in headers and "referer" not in headers
        route.fulfill(content_type="text/html", body="Mock GitHub")
        return
    if not request.url.startswith(origin + "/"):
        route.abort()
        return
    print(json.dumps(dict(url=request.url, headers=headers, method=request.method,
                          body=request.post_data)), flush=True)
    response = json.loads(input())
    if request.url == origin + "/auth/github/start":
        assert response["status"] == 303, response["status"]
        assert headers.get("origin") == origin
        assert "__Host-Flow=" in headers.get("cookie", "")
        assert response["headers"]["location"].startswith(github + "?")
    if request.url.startswith(origin + "/auth/github/callback?"):
        # Chromium may bypass Playwright routing on same-origin redirect hops.
        # Verify the original target, set the cookie, then navigate through a fresh intercept.
        assert response["status"] == 303 and response["headers"].pop("location") == "/"
        response["status"] = 200
        response["headers"]["content-type"] = "text/html"
    if request.url == origin + "/api/usage/unlock":
        assert request.method == "POST" and response["status"] == 200
        assert headers.get("x-csrf-token") and headers.get("origin") == origin
    route.fulfill(**response)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium",
                                         args=["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"])
    page = browser.new_page()
    page.set_default_timeout(5000)
    page.route("**/*", intercept)
    page.goto(origin + "/login")
    assert not page.evaluate("document.cookie")
    assert page.locator("button").evaluate("b=>getComputedStyle(b).backgroundColor") == "rgb(102, 228, 206)"
    page.get_by_role("button", name="Mit GitHub anmelden").click()
    page.wait_for_url(github + "?**")
    assert page.locator("body").inner_text() == "Mock GitHub"
    state = parse_qs(urlsplit(page.url).query)["state"][0]
    page.goto(origin + "/auth/github/callback?code=example&state=" + state)
    page.goto(origin + "/")
    expect(page.locator("em").first).to_have_text("0")
    page.get_by_role("button", name="Nutzung & Kosten").click()
    review = page.get_by_role("button", name="Sperre prüfen")
    review.click()
    page.get_by_role("button", name="Abbrechen").click()
    review.click()
    page.get_by_role("button", name="Geprüft und entsperren").click()
    expect(page.locator("#content")).to_contain_text("Zuletzt entsperrt")
    expect(review).to_have_count(0)
    browser.close()
