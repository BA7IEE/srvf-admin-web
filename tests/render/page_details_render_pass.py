#!/usr/bin/env python3
"""Page detail fixes render pass (local fixtures only).

  * activities list: 状态 sits next to 活动与地点 and stays clear of 操作 at 1070px
  * system settings: 凭证状态 tag shows 已配置 for credentialStatus "configured"
  * settings center: first card is reachable with Tab and Enter navigates to it

Screenshots go to RP_SHOT_DIR (default /tmp/srvf-ux-pages-shots) as <RP_LABEL>-*.png.
Screenshots are taken before the asserts so a before-run still produces images.

Run against this worktree's dev server:
  RP_BASE=http://127.0.0.1:8848 RP_LABEL=after uv run --offline --with playwright python tests/render/page_details_render_pass.py
All /api requests are intercepted; this does not exercise a real backend.
"""
import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
from simple_activity_render_pass import BASE, Fixture

SHOTS = Path(os.environ.get("RP_SHOT_DIR", "/tmp/srvf-ux-pages-shots"))
LABEL = os.environ.get("RP_LABEL", "after")
LIST = "#/srvf/activities-domain/activities"
SETTINGS = "#/srvf/system/settings"
CENTER = "#/srvf/settings-center"
PERMISSIONS = ["storage-setting.read.singleton", "activity.create.record"]
STORAGE = {
    "provider": "local",
    "credentialStatus": "configured",
    "credentialConfigured": True,
    "remarks": None,
}


class DetailsFixture(Fixture):
    def __init__(self):
        super().__init__()
        self.permissions = PERMISSIONS

    def route(self, route):
        request = route.request
        path = urlsplit(request.url).path
        if path == "/api/system/v1/rbac/me/permissions":
            return route.fulfill(status=200, json={"code": 0, "data": {"permissions": [*PERMISSIONS, "user.read.account"]}})
        if path == "/api/admin/v1/activities":
            query = parse_qs(urlsplit(request.url).query)
            assert query["statusCode"][0] in ("published", "completed", "terminated")
            rows = [{"id": "activity-test-1070", "title": "山地搜救培训", "location": "北门集合",
                     "organizationId": "test-org", "activityTypeCode": "training", "statusCode": "published",
                     "phase": "ongoing", "startAt": "2026-12-20T02:00:00Z", "endAt": "2026-12-20T08:00:00Z",
                     "isPublicRegistration": False}] if query["statusCode"] == ["published"] else []
            return route.fulfill(status=200, json={"code": 0, "data": {"items": rows, "total": len(rows),
                                  "pageSize": int(query["pageSize"][0]), "page": int(query["page"][0])}})
        if path == "/api/admin/v1/me":
            body = {"code": 0, "message": "ok", "data": {
                "userId": self.user, "username": "fixture", "email": None, "nickname": "测试组织者",
                "avatarKey": None, "role": "ADMIN", "status": "ACTIVE", "lastLoginAt": None,
                "memberId": "member-fixture-0001"}}
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(body))
        if path == "/api/system/v1/storage-settings" and request.method == "GET":
            return route.fulfill(status=200, content_type="application/json",
                                 body=json.dumps({"code": 0, "message": "ok", "data": STORAGE}))
        return super().route(route)


def login(page):
    page.goto(BASE + "/#/login")
    page.get_by_placeholder("账号").fill("fixture")
    page.get_by_placeholder("密码").fill("Fixture123456")
    page.get_by_role("button", name="登录", exact=True).click()
    page.wait_for_url(lambda u: "/login" not in u)


def main():
    SHOTS.mkdir(parents=True, exist_ok=True)
    failures = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        context = browser.new_context(viewport={"width": 1070, "height": 800})
        context.route("**/*", DetailsFixture().route)
        page = context.new_page()
        login(page)

        page.goto(BASE + "/" + LIST)
        expect(page.get_by_text("新建活动").first).to_be_visible(timeout=20000)
        expect(page.get_by_role("link", name="山地搜救培训", exact=True)).to_be_visible()
        page.wait_for_timeout(800)
        page.screenshot(path=str(SHOTS / f"{LABEL}-activities-1070.png"), full_page=True)
        headers = page.locator(".el-table th").all_inner_texts()
        headers = [h.strip() for h in headers if h.strip()]
        try:
            assert headers[:2] == ["活动与地点", "状态"], f"first headers {headers[:3]}"
            cells = page.locator(".activity-table tbody tr").first.locator("td")
            expect(cells.nth(0)).to_contain_text("北门集合")
            expect(cells.nth(1)).to_contain_text("已发布")
            expect(cells.nth(1)).to_contain_text("进行中")
            assert cells.nth(1).evaluate("""e => {
                const r = e.getBoundingClientRect();
                return r.left > 0 && r.right <= window.innerWidth &&
                    document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest("td")===e
            }""")
            print("PASS activities: title, place, status and phase visible in the first two columns at 1070px")
        except AssertionError as err:
            failures.append(f"activities header order: {err}")
            print(f"FAIL activities header order: {err}")

        page.goto(BASE + "/" + SETTINGS)
        expect(page.get_by_text("凭证状态").first).to_be_visible(timeout=20000)
        page.wait_for_timeout(800)
        page.screenshot(path=str(SHOTS / f"{LABEL}-system-settings-1070.png"), full_page=True)
        tags = page.locator(".el-tag").all_inner_texts()
        if "已配置" in [t.strip() for t in tags] and "configured" not in [t.strip() for t in tags]:
            print("PASS settings: 凭证状态 shows 已配置")
        else:
            failures.append(f"settings tags {tags}")
            print(f"FAIL settings tags {tags}")
        context.close()

        context = browser.new_context(viewport={"width": 1440, "height": 900})
        context.route("**/*", DetailsFixture().route)
        page = context.new_page()
        login(page)
        page.goto(BASE + "/" + CENTER)
        expect(page.locator(".settings-link").first).to_be_visible(timeout=20000)
        # The previous (2, 2) click followed the logo back to the welcome page.
        # Keep the same keyboard starting point without activating that link.
        logo = page.locator(".sidebar-logo-link:visible").first
        logo.focus()
        expect(logo).to_be_focused()
        expect(page).to_have_url(BASE + "/" + CENTER)
        focused = False
        for _ in range(60):
            page.keyboard.press("Tab")
            if page.evaluate("() => document.activeElement?.classList.contains('settings-link')"):
                focused = True
                break
        try:
            assert focused, "no .settings-link reached by Tab"
            expect(page).to_have_url(BASE + "/" + CENTER)
            target = "#/srvf/system/users"
            active = page.locator(".settings-link:focus")
            expect(active).to_have_attribute("href", target)
            print("Tab at", urlsplit(page.url).fragment, "focused", active.get_attribute("href"))
            page.keyboard.press("Enter")
            page.wait_for_url(lambda u: "/srvf/system/users" in u, timeout=8000)
            expect(page).to_have_url(BASE + "/" + target)
            print("Enter reached", urlsplit(page.url).fragment)
            print("PASS settings-center: first card reached by Tab, Enter navigates to 系统账号")
        except Exception as err:
            failures.append(f"settings-center keyboard: {str(err).splitlines()[0]}")
            print(f"FAIL settings-center keyboard: {str(err).splitlines()[0]}")
        context.close()
        browser.close()

    if failures:
        print("FAILED:\n  " + "\n  ".join(failures))
        sys.exit(1)
    print(f"PASS: page detail checks ({LABEL}); screenshots in {SHOTS}")


if __name__ == "__main__":
    main()
