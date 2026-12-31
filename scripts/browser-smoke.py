"""Run only against a disposable local database. This creates test accounts and messages."""
import os
from uuid import uuid4
from playwright.sync_api import expect, sync_playwright

key = uuid4().hex[:8]
url = f"http://localhost:{int(os.environ.get('CHAT_TEST_PORT', '3001'))}"
errors = []

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()

    def session(name, width, height):
        page = browser.new_page(viewport={"width": width, "height": height})
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        if width == 1280 and os.environ.get("GITHUB_ACTIONS"):
            page.screenshot(path="tmp/screens/sign-in.png")
        page.click("[data-switch=register]")
        page.fill("#register [name=displayName]", name)
        page.fill("#register [name=username]", name.lower() + "_" + key)
        page.fill("#register [name=password]", "test-" + uuid4().hex)
        page.click("#register .password-toggle")
        page.click("#register .primary")
        page.wait_for_url("**/group")
        return page

    desktop = session("Dev", 1280, 820)
    mobile = session("Asha", 390, 844)
    outsider = session("Leo", 360, 780)
    desktop.locator("[data-open=new-direct]").first.click()
    desktop.fill("#new-direct input", "asha_" + key)
    desktop.click("#new-direct .primary")
    expect(desktop.locator("#send-status")).to_have_text("Connected")
    assert outsider.request.get(desktop.url + "/history").status == 403
    assert outsider.request.get(desktop.url).status == 403
    mobile.reload()
    mobile.fill("#filter", "dev_" + key)
    mobile.locator(".row:visible").click()
    expect(desktop.locator("#count")).to_have_text("2")
    expect(mobile.locator("#send-status")).to_have_text("Connected")
    desktop.fill("textarea", "Are we still on for the demo?")
    expect(mobile.locator("#typing-text")).to_contain_text("typing")
    desktop.press("textarea", "Enter")
    expect(mobile.locator("article p").last).to_have_text("Are we still on for the demo?", timeout=15000)
    expect(desktop.locator("#delivery")).to_contain_text("Saved")
    mobile.fill("textarea", "Absolutely! I’ll join from my phone.")
    mobile.press("textarea", "Enter")
    expect(desktop.locator("article")).to_have_count(2, timeout=15000)
    expect(mobile.locator("#delivery")).to_contain_text("Saved")
    if os.environ.get("GITHUB_ACTIONS"):
        desktop.screenshot(path="tmp/screens/desktop.png")
        mobile.screenshot(path="tmp/screens/mobile.png")
    mobile.fill("textarea", "draft")
    mobile.reload()
    expect(mobile.locator("textarea")).to_have_value("draft")
    expect(mobile.locator("article")).to_have_count(2)
    expect(mobile.locator("#send-status")).to_have_text("Connected")
    mobile.evaluate("socket.disconnect()")
    desktop.fill("textarea", "<img src=x> missed while offline")
    desktop.press("textarea", "Enter")
    expect(desktop.locator("article")).to_have_count(3, timeout=15000)
    mobile.evaluate("socket.connect()")
    expect(mobile.locator("article")).to_have_count(3)
    assert mobile.locator("article img").count() == 0
    for page in [desktop, mobile, outsider]:
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    mobile.click(".back")
    mobile.click('button[aria-label="Create room"]')
    mobile.fill("#new-room input", "Project " + key)
    mobile.click("#new-room .primary")
    expect(mobile.locator("h1")).to_have_text("Project " + key)
    desktop.click('[aria-label="Sign out"]')
    desktop.wait_for_url("**/auth")
    assert not errors, errors
    browser.close()
