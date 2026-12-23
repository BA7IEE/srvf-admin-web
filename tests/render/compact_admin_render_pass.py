#!/usr/bin/env python3
"""本地夹具验收紧凑筛选、查询参数和活动详情。RP_BASE 指向本仓 Vite。"""
import os
import sys
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
from simple_activity_render_pass import BASE, ID, LIST
from ux_audit_fixes_render_pass import AuditFixture, login

AUDIT = "/api/system/v1/audit-logs"
ACTIVITY = "/api/admin/v1/activities/" + ID


class CompactFixture(AuditFixture):
    def route(self, route):
        url = urlsplit(route.request.url)
        if url.netloc != urlsplit(BASE).netloc:
            return route.abort("blockedbyclient")
        if url.path == AUDIT:
            return self.ok(route, dict(items=[], page=1, pageSize=10, total=0))
        if url.path == ACTIVITY:
            return self.ok(route, dict(
                id=ID, title="周末山地救援训练", statusCode="published", phase="upcoming",
                activityTypeCode="training", activityTypeDisplayName="培训活动",
                allocationModeCode="first_come", registrationModeCode="open_apply",
                visibilityCode="internal", isPublicRegistration=True, capacity=24,
                gradeCodes=[], location="训练中心北门", locationSupplement="集合后统一乘车",
                startAt="2027-12-26T01:00:00Z", endAt="2027-12-26T10:00:00Z",
                content=dict(format="markdown", body="请携带个人装备和饮用水。")
            ))
        if url.path == ACTIVITY + "/positions":
            return self.ok(route, [])
        if url.path == ACTIVITY + "/participation-summary":
            return self.ok(route, {
                "registrationCounts": {"total": 0, "pending": 0, "pass": 0, "waitlisted": 0},
                "attendeeCount": 0, "noShowCount": 0, "totalServiceHours": "0",
                "totalContributionPoints": "0", "attendanceRate": 0
            })
        if url.path == ACTIVITY + "/feedback-summary":
            return self.ok(route, {
                "count": 0, "avgRating": None, "feedbackRate": 0,
                "ratingDistribution": [{"rating": i, "count": 0} for i in range(1, 6)]
            })
        return super().route(route)


def check_filters(page):
    page.goto(BASE + "/#/srvf/system/audit-logs")
    form = page.get_by_role("form", name="列表筛选")
    event = form.locator("#audit-event-filter")
    resource = form.locator("#audit-resource-id")
    toggle = form.locator("button[aria-controls]")
    expect(event).to_be_visible()
    expect(resource).to_be_hidden()
    expect(form.get_by_role("button", name="查询")).to_have_css("background-color", "rgb(196, 0, 27)")
    assert 56 <= form.bounding_box()["height"] <= 64
    event.fill("auth.login")
    toggle.click()
    resource.fill("  case-42  ")
    toggle.click()
    expect(resource).to_be_hidden()
    expect(toggle).to_contain_text("已选")
    with page.expect_request(lambda req: urlsplit(req.url).path == AUDIT) as query:
        form.get_by_role("button", name="查询").click()
    args = parse_qs(urlsplit(query.value.url).query)
    assert args["event"] == ["auth.login"] and args["resourceId"] == ["case-42"]
    page.set_viewport_size({"width": 1024, "height": 800})
    expect(event).to_be_hidden()
    assert 56 <= form.bounding_box()["height"] <= 64
    toggle.click()
    expect(event).to_have_value("auth.login")
    expect(resource).to_have_value("  case-42  ")
    with page.expect_request(lambda req: urlsplit(req.url).path == AUDIT) as reset:
        form.get_by_role("button", name="重置").click()
    assert parse_qs(urlsplit(reset.value.url).query) == {"page": ["1"], "pageSize": ["10"]}
    expect(event).to_have_value("")
    expect(resource).to_have_value("")


def check_details(page):
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(BASE + "/#" + LIST + "/" + ID)
    page.get_by_role("tab", name="基本信息").click()
    heading = page.get_by_role("heading", name="周末山地救援训练")
    expect(heading).to_have_css("font-size", "18px")
    expect(page.locator(".detail-toolbar .el-tag")).to_have_text("已发布")
    action = page.get_by_role("button", name="查看报名", exact=True)
    expect(action).to_have_count(1)
    expect(page.get_by_role("button", name="查看打卡")).to_have_count(0)
    assert action.bounding_box()["x"] > heading.bounding_box()["x"]
    card = page.locator(".el-card").filter(has=page.get_by_role("tab", name="基本信息"))
    expect(card.get_by_role("heading", name="详情正文")).to_have_css("font-size", "16px")
    expect(card.locator(".el-empty").filter(has_text="还没有岗位")).to_be_visible()
    tables = page.locator(".el-descriptions.srvf-facts table.is-bordered")
    expect(tables).to_have_count(2)
    for table in tables.all():
        expect(table.locator("tr").first.locator(".el-descriptions__label")).to_have_count(3)
    action.click()
    expect(page.get_by_role("tab", name="报名")).to_have_attribute("aria-selected", "true")
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("tab", name="基本信息").click()
    for table in tables.all():
        expect(table.locator("tr").first.locator(".el-descriptions__label")).to_have_count(1)
    assert card.evaluate("el => el.scrollWidth <= el.clientWidth")


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=os.environ.get("RP_CHROMIUM_CHANNEL", "chrome"))
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
        fixture = CompactFixture()
        ctx.route("**/*", fixture.route)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        login(page)
        check_filters(page)
        check_details(page)
        assert not errors and not fixture.unexpected, (errors, fixture.unexpected)
        browser.close()
    print("PASS: compact filters preserve query, reset and responsive activity details")


if __name__ == "__main__":
    main()
