"""Route all Chromium traffic to the Node fixture or a fake GitHub page."""
import json
import sys

from playwright.sync_api import sync_playwright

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
    if request.url not in (origin + "/login", origin + "/auth/github/start"):
        route.abort()
        return
    print(json.dumps(dict(url=request.url, headers=headers, method=request.method,
                          body=request.post_data)), flush=True)
    response = json.loads(input())
    if request.method == "POST":
        assert response["status"] == 303, response["status"]
        assert headers.get("origin") == origin
        assert "__Host-Flow=" in headers.get("cookie", "")
        assert response["headers"]["location"].startswith(github + "?")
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
    browser.close()
