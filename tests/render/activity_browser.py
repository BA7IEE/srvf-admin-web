"""Activity list and detail at two widths using only the repo's fixture API."""
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from activity_list_narrow_render_pass import ListFixture, main as check_list
from activity_review_scope_render_pass import main as check_review_scope
from activity_submitted_render_pass import main as check_submitted
from simple_activity_render_pass import BASE, LIST


def capture(browser, width, height):
    context = browser.new_context(
        viewport={"width": 1440, "height": 900},
        timezone_id="Asia/Shanghai",
        locale="zh-CN",
        service_workers="block",
        reduced_motion="reduce",
    )
    fixture = ListFixture()
    fixture.scroll_case = True
    context.route("**/*", fixture.route)

    # This organiser has local activity permissions, no global settlement role.
    def global_permissions(route):
        assert route.request.method == "GET"
        route.fulfill(json={"code": 0, "message": "ok", "data": {"permissions": []}})

    context.route(BASE + "/api/system/v1/rbac/me/permissions", global_permissions)
    page = context.new_page()
    page.set_default_timeout(20000)
    output = Path(os.environ["SCREEN_DIR"])
    try:
        page.goto(BASE + "/#/login")
        page.get_by_placeholder("账号").fill("fixture")
        page.get_by_placeholder("密码").fill("Fixture123456")
        page.get_by_role("button", name="登录", exact=True).click()
        page.wait_for_url(lambda url: "/login" not in url)
        page.get_by_role("link", name="活动列表", exact=True).click()
        page.wait_for_url("**" + LIST)
        page.set_viewport_size({"width": width, "height": height})
        target = page.locator('[data-activity-row="fixture-activity"]')
        expect(target).to_be_visible()
        expect(page.locator(".el-table .el-loading-mask")).to_be_hidden()
        page.evaluate("document.fonts.ready")
        target.click(trial=True)
        page.screenshot(path=output / f"list-{width}.png", animations="disabled")
        target.click()
        expect(page.get_by_role("heading", name="测试活动标题")).to_be_visible()
        jobs = page.get_by_role("region", name="活动岗位")
        expect(jobs.get_by_text("现场保障", exact=True)).to_be_visible()
        expect(jobs.locator(".el-loading-mask")).to_be_hidden()
        progress = page.locator(".settlement-progress")
        expect(progress.get_by_text("无权查看结算", exact=True)).to_be_visible()
        expect(progress.get_by_role("link")).to_have_count(0)
        page.screenshot(path=output / f"detail-{width}.png", animations="disabled")
        page.get_by_role("button", name="返回活动列表", exact=True).click()
        expect(target).to_be_focused()
        expect(target).to_be_in_viewport()
        errors = page.page_errors()
        assert not errors, [(error.stack or str(error))[:1200] for error in errors]
        print(f"PASS {width}x{height}: list, detail, return to selected row")
    finally:
        context.close()


if __name__ == "__main__":
    with sync_playwright() as engine:
        os.environ["RP_CHROMIUM"] = engine.chromium.executable_path
        with engine.chromium.launch(channel="chromium") as browser:
            for size in [(1440, 900), (390, 844)]:
                capture(browser, *size)
    check_list()
    check_review_scope()
    check_submitted()
