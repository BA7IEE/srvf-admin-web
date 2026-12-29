#!/usr/bin/env python3
"""Run against a local admin dev server with Python Playwright and Chromium.

RP_BASE=http://127.0.0.1:8848 python tests/render/daily_workflows_render_pass.py
Every API call is intercepted, including login. No real account or backend.
"""
import copy
import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
from simple_activity_render_pass import BASE, Fixture

ADMIN = "/api/admin/v1/"
REVIEWS = ADMIN + "activity-publish-reviews"
QUEUE = "/srvf/workbench/approvals"
SAMPLE = json.loads(
    (Path(__file__).resolve().parents[1] / "fixtures/publish-review-v5.synthetic.json")
    .read_text(encoding="utf-8")
)


class DailyFixture(Fixture):
    def __init__(self):
        super().__init__()
        self.user = "reviewer-001"
        self.permissions = [
            "activity-registration.read.record", "activity-registration.approve.record",
            "activity-review.read.request", "activity.publish.record",
            "activity-review.return.request", "attendance.read.sheet",
            "activity.read.record", "activity.complete.record", "activity.cancel.record",
            "activity.delete.record",
        ]
        self.writes = []
        self.scans = []
        self.registrations = [
            dict(id=f"signup-{i}", activityId="training-1", activityTitle="山地训练",
                 memberId=f"member-{i}", memberLabel=f"合成队员{i}", statusCode="pending",
                 registeredAt="2026-10-01T00:00:00Z", activityPosition=None)
            for i in range(11)
        ]
        self.reviews = [
            dict(copy.deepcopy(SAMPLE["review"]), id=f"review-{i}", activityId=f"training-{i}")
            for i in (1, 2)
        ]
        self.activities = [
            dict(id=f"training-{i}", title=f"山地训练 {i}", activityTypeCode="training",
                 statusCode="published", phase="ended" if i > 100 else "ongoing",
                 startAt="2026-10-01T10:00:00Z", endAt="2026-10-01T12:00:00Z",
                 isPublicRegistration=False, location="合成训练场")
            for i in range(1, 103)
        ]
        self.settlements = [
            dict(activityId="training-101", statusCode="approved", postingBatchStatusCode="committed"),
            dict(activityId="training-102", statusCode="submitted", reviewStage="first"),
        ]

    def route(self, route):
        request = route.request
        url = urlsplit(request.url)
        if url.netloc != urlsplit(BASE).netloc:
            return route.abort("blockedbyclient")
        path, method = url.path, request.method
        if not path.startswith("/api/"):
            return route.continue_()
        if path in ("/api/auth/v1/login", ADMIN + "me", "/api/system/v1/authz/me/effective-permissions"):
            return super().route(route)
        query = {k: v[0] for k, v in parse_qs(url.query).items()}

        def ok(data):
            return route.fulfill(json={"code": 0, "message": "ok", "data": data})

        def paginate(rows):
            page, size = int(query.get("page", 1)), int(query.get("pageSize", 10))
            start = (page - 1) * size
            return ok(dict(page=page, pageSize=size, total=len(rows), items=rows[start:start + size]))

        if method != "GET":
            self.writes.append((method, path))
        if path in ("/api/system/v1/dict-options/activity_status", "/api/system/v1/dict-options/registration_status",
                    "/api/system/v1/dict-options/activity_type"):
            assert method == "GET"
            return ok([])
        if path == "/api/system/v1/rbac/me/permissions":
            return ok({"permissions": self.permissions})
        if path == ADMIN + "meta/dashboard-summary":
            return ok(dict(registrations=dict(pending=len(self.registrations), waitlisted=0),
                           activities=dict(published=len(self.activities), pendingCompletion=len(self.activities) - 100)))
        if path == ADMIN + "activities":
            if "dateFrom" in query:
                return paginate([])
            assert query["statusCode"] == "published" and query["pageSize"] == "100"
            self.scans.append(query["page"])
            return paginate(self.activities)
        if path in ("/api/system/v1/dict-options/gender_requirement", ADMIN + "activities/organization-options"):
            assert method == "GET"
            return ok([])
        if path == ADMIN + "activities/training-101":
            assert method == "GET"
            return ok(self.activities[100])
        if path == ADMIN + "activities/training-101/complete":
            assert method == "POST"
            return ok(dict(self.activities.pop(100), statusCode="completed"))
        if path == ADMIN + "registrations":
            assert query["statusCode"] == "pending"
            return paginate(self.registrations)
        if path == ADMIN + "activities/training-1/registrations/signup-10/approve":
            assert method == "PATCH"
            return ok(dict(self.registrations.pop(), statusCode="pass"))
        if path == ADMIN + "attendance-settlements":
            return paginate([row for row in self.settlements
                             if all(row.get(k) == query[k] for k in ("activityId", "statusCode") if k in query)])
        if path == REVIEWS:
            assert query["status"] == "pending"
            return paginate([row for row in self.reviews if row["status"] == "pending"])
        if path.startswith(REVIEWS + "/"):
            review_id, _, action = path[len(REVIEWS) + 1:].partition("/")
            row = next(item for item in self.reviews if item["id"] == review_id)
            if action == "referenced-policies":
                return ok(dict(SAMPLE["policies"], reviewId=review_id, activityId=row["activityId"]))
            if not action:
                return ok(row)
            assert action in ("approve", "return") and method == "POST"
            body = request.post_data_json
            assert body["operationKey"] and row["status"] == "pending"
            row.update(status="approved" if action == "approve" else "returned",
                       reviewedByUserId=self.user, reviewedAt="2099-01-02T00:00:00.000Z",
                       reviewNote=body["reviewNote"])
            return ok(row)
        self.unexpected.append((method, path))
        return route.abort("blockedbyclient")


def button(container, name):
    return container.get_by_role("button", name=name, exact=True)


def login(page):
    page.goto(BASE + "/#/login")
    page.get_by_placeholder("账号").fill("fixture")
    page.get_by_placeholder("密码").fill("Fixture123456")
    button(page, "登录").click()
    page.wait_for_url("**" + QUEUE)


def check_workflows(page, fixture):
    login(page)
    nav = page.locator(".queue-nav")
    badges = nav.locator(".queue-count")
    expect(badges).to_have_text(["11", "2", "1"])
    expect(nav.locator("[aria-current=true]")).to_contain_text("待审报名")
    rows = page.locator(".el-table__row:visible")
    expect(rows).to_have_count(10)
    page.locator(".el-pager .number").filter(has_text="2").first.click()
    expect(rows).to_have_count(1)
    button(rows.first, "审核通过").click()
    button(page, "确定通过").click()
    expect(rows).to_have_count(10)
    expect(badges).to_have_text(["10", "2", "1"])

    # Simulate another operator clearing the rest of the first queue.
    fixture.registrations.clear()
    button(page, "我的待办").click()
    panel = page.locator(".todo-panel")
    expect(panel.locator(".todo-panel__count")).to_have_text(["2", "1", "2"])
    button(panel, "选择审批队列").click()
    expect(page).to_have_url(BASE + "/#" + QUEUE)
    expect(nav.locator("[aria-current=true]")).to_contain_text("活动发布审核")
    page.goto(BASE + "/#" + QUEUE + "?task=choose")
    expect(page.get_by_test_id("publish-review-list")).to_be_visible()
    button(page, "核对申请").first.click()
    for index, (action, note) in enumerate([("通过并发布", "已核对"), ("退回修改", "地点待确认")], 1):
        page.wait_for_url(f"**/review-{index}")
        # An initial submission only authorizes its frozen snapshot until approval.
        expect(button(page, "查看活动")).to_have_count(0)
        expanded = page.locator(".el-collapse-item.is-active .el-collapse-item__header")
        expect(expanded.first).to_contain_text("活动安排")
        button(page, action).click()
        dialog = page.get_by_role("dialog")
        dialog.get_by_role("textbox").fill(note)
        dialog.locator(".el-checkbox").click()
        button(dialog, "确认" + action).click()
        if index == 1:
            expect(button(page, "查看活动")).to_be_visible()
            button(page, "下一条待审").click()
    page.wait_for_url("**/approvals?task=publish")
    expect(badges).to_have_text(["0", "0", "1"])
    expect(page.get_by_text("当前可见组织范围内没有待审申请", exact=True)).to_be_visible()

    button(page, "我的待办").click()
    panel.locator(".todo-panel__row").filter(has_text="待完结活动").click()
    expect(rows).to_have_count(2)
    for row in [rows.first, rows.last]:
        expect(button(row, "完结")).to_have_count(0)
        button(row, "核对结算进度").click()
    expect(button(rows.first, "完结")).to_be_enabled()
    expect(button(rows.last, "完结")).to_be_disabled()
    assert fixture.scans == ["1", "2"]
    button(rows.first, "更多操作 山地训练 101").click()
    menu = page.locator(".el-dropdown-menu:visible")
    expect(menu).to_contain_text("取消这场活动")
    expect(menu).to_contain_text("删除")
    expect(menu).not_to_contain_text("完结")
    page.keyboard.press("Escape")
    button(rows.first, "完结").click()
    button(page, "再想想").click()
    expect(page.locator(".el-message-box:visible")).to_have_count(0)
    assert len(fixture.writes) == 3
    button(rows.first, "完结").click()
    button(page, "确定完结").click()
    expect(rows).to_have_count(1)
    expect(rows.first).to_contain_text("山地训练 102")
    button(rows.first, "核对结算进度").click()
    expect(button(rows.first, "完结")).to_be_disabled()
    assert fixture.scans == ["1", "2", "1", "2"]
    button(page, "我的待办").click()
    expect(panel.locator(".todo-panel__count")).to_have_text(["1", "1"])
    assert fixture.writes == [
        ("PATCH", ADMIN + "activities/training-1/registrations/signup-10/approve"),
        ("POST", REVIEWS + "/review-1/approve"),
        ("POST", REVIEWS + "/review-2/return"),
        ("POST", ADMIN + "activities/training-101/complete"),
    ]


def check_session_change(browser, errors, edit):
    fixture = DailyFixture()
    if edit:
        fixture.permissions.append("activity.update.record")
    context = browser.new_context(service_workers="block", viewport={"width": 1280, "height": 800})
    context.route("**/*", fixture.route)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(12000)
    try:
        login(page)
        button(page, "我的待办").click()
        page.locator(".todo-panel__row").filter(has_text="待完结活动").click()
        row = page.locator(".el-table__row:visible").first
        expect(row).to_contain_text("山地训练 101")
        if edit:
            button(row, "更多操作 山地训练 101").click()
            page.get_by_role("menuitem", name="编辑活动", exact=True).click()
            pending = page.get_by_role("dialog", name="编辑活动", exact=True)
        else:
            button(row, "核对结算进度").click()
            button(row, "完结").click()
            pending = button(page, "确定完结")
        expect(pending).to_be_visible()
        other = context.new_page()
        other.goto(BASE + "/platform-config.json")
        other.evaluate("localStorage.removeItem('user-info')")
        expect(page.get_by_test_id("activity-workspace")).to_contain_text("登录信息已改变")
        expect(pending).to_have_count(0)
        assert not fixture.writes and not fixture.unexpected, (fixture.writes, fixture.unexpected)
    finally:
        context.close()


def main():
    assert urlsplit(BASE).hostname in {"localhost", "127.0.0.1", "::1"}
    fixture, errors = DailyFixture(), []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("RP_CHROMIUM") or None)
        context = browser.new_context(service_workers="block", viewport={"width": 1512, "height": 1000})
        context.route("**/*", fixture.route)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(12000)
        expect.set_options(timeout=12000)
        try:
            check_workflows(page, fixture)
            context.close()
            check_session_change(browser, errors, edit=False)
            check_session_change(browser, errors, edit=True)
        finally:
            browser.close()
            assert not errors and not fixture.unexpected, (errors, fixture.unexpected)
    print("PASS: registration, queue badges, bell, consecutive reviews and cross-page completion")


if __name__ == "__main__":
    main()
