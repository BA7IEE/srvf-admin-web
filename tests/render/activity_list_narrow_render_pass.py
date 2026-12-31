#!/usr/bin/env python3
"""Check activity table on narrow and desktop viewports with local fixtures only.

Run against this worktree's dev server:
  uv run --offline --with playwright python tests/render/activity_list_narrow_render_pass.py
All API calls are intercepted; this does not exercise a real backend.
"""
import json
import os
import re
import sys
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
from simple_activity_render_pass import BASE, Fixture, LIST


class ListFixture(Fixture):
    def __init__(self):
        super().__init__()
        self.permissions.append("org.read.node")
        self.replaced = False
        self.scroll_case = False
        self.compare = False
        self.fail_page = False
        self.queries = []
        self.reads_by_activity = []

    def route(self, route):
        url = urlsplit(route.request.url)
        if url.netloc != urlsplit(BASE).netloc:
            return route.abort("blockedbyclient")
        if url.path == "/api/admin/v1/organizations/tree-options":
            return route.fulfill(json={"code": 0, "message": "ok", "data": [
                {"id": "north", "label": "北区", "children": [
                    {"id": "organization-fixture-0001", "label": "培训组", "children": []}]},
                {"id": "south", "label": "南区", "children": [
                    {"id": "organization-fixture-0002", "label": "培训组", "children": []}]}]})
        detail = "/api/admin/v1/activities/fixture-activity"
        if url.path in [detail, detail + "/positions"]:
            assert route.request.method == "GET"
            self.reads_by_activity.append(url.path)
            if url.path == detail:
                self.replaced = not self.scroll_case and not self.compare
                data = dict(self.row, publishedAt="2026-11-10T02:00:00Z",
                            registrationModeCode="admin_only", visibilityCode="department")
            else:
                data = [dict(activityPositionId="position-one", activityId="fixture-activity",
                             name="现场保障", attendanceRoleCode="member", capacity=5, sortOrder=1,
                             startAt=None, endAt=None, genderRequirementCode=None)]
            return route.fulfill(json={"code": 0, "message": "ok", "data": data})
        if url.path == "/api/admin/v1/activities":
            query = parse_qs(url.query)
            assert query.get("statusCode") == ["published"]
            data = {"items": [{"id": "fixture-activity", "title": "测试活动标题",
                    "activityTypeCode": "training", "location": "测试地点",
                    "startAt": "2026-11-12T00:00:00Z", "endAt": "2026-11-12T02:00:00Z",
                    "organizationId": "organization-fixture-0001", "phase": "ended", "statusCode": "published",
                    "isPublicRegistration": False}], "total": 1, "page": 1,
                    "pageSize": int(query["pageSize"][0])}
            self.row = data["items"][0]
            self.queries.append(query)
            if self.compare:
                south = dict(self.row, id="southern-activity", organizationId="organization-fixture-0002")
                matches = [self.row, south]
                if query.get("initiatedByMe") == ["true"]:
                    matches = [south]
                if "organizationId" in query:
                    matches = [item for item in matches if item["organizationId"] == query["organizationId"][0]]
                if query.get("includeDescendants") == ["true"]:
                    if self.fail_page and query["page"] == ["2"]:
                        return route.fulfill(json={"code": 20004, "message": "读取失败", "data": None})
                    next_event = dict(self.row, id="next-event", title=(
                        "测试活动 · 冬季山地联合救援培训与应急物资转运实地演练"
                        "（第二期）夜间协作及现场医疗保障组"
                    ))
                    matches = [dict(self.row, id=f"earlier-{i}", title=f"测试活动 {i}") for i in range(10)] + matches + [next_event]
                index, size = int(query["page"][0]), data["pageSize"]
                data.update(items=matches[(index - 1) * size:index * size], total=len(matches), page=index)
            if self.scroll_case:
                data["items"] = [self.row if i == 1 else dict(self.row, id=f"other-{i}", title=f"其他活动 {i}")
                                 for i in range(10)]
                data["total"] = 10
            if self.replaced:
                self.row["id"] = "same-title-other-activity"
            return route.fulfill(status=200, content_type="application/json",
                                 body=json.dumps({"code": 0, "message": "ok", "data": data}))
        if url.path == "/api/app/v1/my/managed-activities":
            query = parse_qs(url.query)
            assert query["statusCode"] == ["draft"]
            return route.fulfill(status=200, json={"code": 0, "message": "ok", "data": {
                "items": [], "total": 0, "page": 1, "pageSize": int(query["pageSize"][0])}})
        return super().route(route)


class RowFixture(ListFixture):
    def __init__(self, mode):
        super().__init__()
        self.compare = True
        self.permissions = ["org.read.node"]
        self.touch = mode == "touch"
        self.fail_page = self.touch
        if mode != "touch":
            self.permissions += ["activity.update.record", "authz.action-state.decision"]
        if mode == "mixed":
            self.permissions.append("activity.delete.record")

    def route(self, route):
        request = route.request
        url = urlsplit(request.url)
        if url.netloc != urlsplit(BASE).netloc:
            return route.abort("blockedbyclient")

        def ok(data):
            return route.fulfill(json={"code": 0, "message": "ok", "data": data})

        if not self.touch and url.path == "/api/admin/v1/me":
            return ok(dict(userId=self.user, username="fixture", nickname="测试组织者",
                           role="ADMIN", status="ACTIVE", memberId=self.member))
        if url.path.endswith("/rbac/me/permissions"):
            return ok({"permissions": self.permissions})
        if url.path.endswith("/authz/action-state/batch"):
            items = request.post_data_json["items"]

            def decision(item):
                allowed = item["resourceId"] == "fixture-activity" and item["action"] == "activity.update.record"
                return dict(item, allowed=allowed, reason="matched" if allowed else "out_of_scope")

            return ok({"items": [decision(item) for item in items]})
        if url.path == "/api/admin/v1/activities":
            query = parse_qs(url.query)
            self.queries.append(query)
            page = int(query["page"][0])
            size = int(query["pageSize"][0])
            if query["statusCode"] != ["published"]:
                return ok(dict(items=[], total=0, page=page, pageSize=size))
            if page == 2 and self.fail_page:
                self.fail_page = False
                return route.fulfill(json={"code": 20004, "message": "读取失败", "data": None})
            self.row = dict(id="fixture-activity", title="周末水域救援", activityTypeCode="training",
                            location="森林公园北门 · 志愿服务站集合", organizationId="organization-fixture-0001",
                            statusCode="published", phase="upcoming", isPublicRegistration=False,
                            startAt="2027-01-13T00:30:00Z", endAt="2027-01-13T04:30:00Z")
            # Leave enough rows above the target for the floating button to appear.
            index = 13 if self.touch else 0
            rows = [dict(self.row, id=f"other-{i}") for i in range(15)]
            rows[index] = self.row
            rows[index + 1]["title"] = "冬季山地联合救援培训与应急物资转运实地演练（第二期）夜间协作与现场医疗保障组"
            return ok(dict(items=rows[(page - 1) * size:page * size], total=len(rows), page=page, pageSize=size))
        return super().route(route)


def check_row_actions(browser, width, mode):
    touch = mode == "touch"
    context = browser.new_context(viewport={"width": 1366, "height": 768},
                                  has_touch=touch, service_workers="block")
    fixture = RowFixture(mode)
    context.route("**/*", fixture.route)
    page = context.new_page()
    page.goto(BASE + "/#/login")
    page.get_by_placeholder("账号").fill("fixture")
    page.get_by_placeholder("密码").fill("Fixture123456")
    page.get_by_role("button", name="登录", exact=True).click()
    page.get_by_role("link", name="活动列表", exact=True).click()
    anchor = page.locator('[data-activity-row="fixture-activity"]')
    if touch:
        page.set_viewport_size({"width": width, "height": 844})
        expect(page.locator(".mobile-bottom").first).to_be_visible()
        expect(page.locator(".owner-hint")).to_be_visible()
        expect(page.get_by_role("checkbox", name=re.compile("我发布的.*按原发起人"))).not_to_be_checked()
        page.locator(".dept-choice input[role=combobox]").fill("培训组")
        page.get_by_role("option", name="北区 / 培训组", exact=True).tap()
        expect(page.locator(".result-summary")).to_contain_text("北区 / 培训组")
        page.locator(".activity-pages .btn-next").tap()
        retry = page.get_by_role("button", name="重新加载", exact=True)
        expect(retry).to_be_visible()
        failed = fixture.queries[-1]
        retry.tap()
        expect(page.locator(".result-summary")).to_contain_text("已加载第 11")
        assert fixture.queries[-1] == failed and failed["page"] == ["2"]
        assert failed["organizationId"] == ["organization-fixture-0001"]
        entry = anchor.locator("xpath=ancestor::tr").get_by_role("button", name="查看详情", exact=True)
        # Put the action vertically level with Back to top, including after a layout change.
        entry.evaluate("""e => {
            const r = e.getBoundingClientRect();
            e.closest('.activity-workspace').closest('.el-scrollbar__wrap').scrollTop +=
                r.top + r.height / 2 - (innerHeight - 30);
        }""")
        expect(page.locator(".el-backtop")).to_be_visible()
        hit = entry.evaluate("""e => {
            const r = e.getBoundingClientRect(), back = document.querySelector('.el-backtop').getBoundingClientRect();
            const text = document.createTreeWalker(e, NodeFilter.SHOW_TEXT, {
                acceptNode: n => n.data.trim().endsWith('情') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
            }).nextNode();
            const range = document.createRange();
            range.setStart(text, text.textContent.trimEnd().length - 1);
            range.setEnd(text, text.textContent.trimEnd().length);
            const last = range.getBoundingClientRect();
            const points = [r, last].map(b => [b.x+b.width/2, b.y+b.height/2]);
            return {r, back, last, points, hits: points.map(([x,y]) => e.contains(document.elementFromPoint(x,y)))};
        }""")
        button, back = hit["r"], hit["back"]
        assert button["width"] >= 44 and button["height"] >= 44 and button["right"] <= back["left"], hit
        assert hit["last"]["width"] > 0 and all(hit["hits"]), hit
        assert all(back["top"] <= y <= back["bottom"] for x, y in hit["points"]), hit
        page.touchscreen.tap(*hit["points"][1 if width == 390 else 0])
        expect(page.get_by_role("heading", name="周末水域救援", exact=True)).to_be_visible()
        page.get_by_role("button", name="返回活动列表", exact=True).tap()
        expect(anchor).to_be_focused()
        expect(page.locator(".el-pager .is-active")).to_have_text("2")
        anchor.press("ArrowDown")
        following = page.locator('[data-activity-row="other-14"]')
        expect(following).to_be_focused()
        expect(following).to_contain_text("现场医疗保障组")
        assert following.evaluate("e => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1")
    else:
        rejected = page.locator('[data-activity-row="other-1"]').locator("xpath=ancestor::tr")
        expect(rejected).to_contain_text("查看详情")
        for row, allowed in [(rejected, False), (anchor.locator("xpath=ancestor::tr"), True)]:
            trigger = row.get_by_role("button", name=re.compile("更多操作"))
            menu = page.locator(f'[role="menu"][aria-labelledby="{trigger.get_attribute("id")}"]')
            edit = menu.get_by_role("menuitem", name="编辑活动", exact=True)
            if allowed:
                trigger.press("Enter")
                expect(edit).to_be_enabled()
            else:
                trigger.click()
                expect(edit).to_be_disabled()
            if mode == "mixed":
                expect(menu.get_by_role("menuitem", name="删除", exact=True)).to_be_disabled()
            page.keyboard.press("Escape")
            expect(edit).to_be_hidden(timeout=5000)
            expect(trigger).to_be_focused()
        anchor.press("ArrowDown")
        expect(page.locator('[data-activity-row="other-1"]')).to_be_focused()
    assert not page.page_errors()
    context.close()


def main():
    with sync_playwright() as p:
        executable = os.environ.get("RP_CHROMIUM")
        browser = p.chromium.launch(headless=True, **({"executable_path": executable} if executable else {"channel": "chrome"}))
        context = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
        fixture = ListFixture()
        context.route("**/*", fixture.route)
        page = context.new_page()
        page.goto(BASE + "/#/login")
        page.get_by_placeholder("账号").fill("fixture")
        page.get_by_placeholder("密码").fill("Fixture123456")
        page.get_by_role("button", name="登录", exact=True).click()
        page.wait_for_url(lambda u: "/login" not in u)
        page.get_by_role("link", name="活动列表", exact=True).click()
        page.wait_for_url("**" + LIST)
        page.set_viewport_size({"width": 390, "height": 844})
        row = page.locator(".el-table tbody tr").filter(has_text="测试活动标题")
        expect(row).to_have_count(1)
        expect(page.locator(".el-table .el-loading-mask")).to_be_hidden()
        title = row.get_by_role("link", name="测试活动标题", exact=True)
        expect(title).to_be_visible()
        title.scroll_into_view_if_needed()
        assert title.evaluate("e => { const r=e.getBoundingClientRect(); return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('td') === e.closest('td') }")
        action = row.get_by_role("button", name="管理活动", exact=True)
        action.scroll_into_view_if_needed()
        expect(action).to_be_visible()
        assert action.evaluate("e => { const r=e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) }")
        more = row.get_by_role("button", name="更多操作 测试活动标题", exact=True)
        edit = page.get_by_role("menuitem", name="编辑活动", exact=True)
        more.click()
        expect(edit).to_be_visible()
        expect(edit).to_be_enabled()
        edit.click(trial=True)
        page.keyboard.press("Escape")
        for width in [360, 390]:
            page.set_viewport_size({"width": width, "height": 844})
            expect(page.locator(".mobile-bottom")).to_be_visible()
            expect(page.locator(".activity-workspace")).to_have_class(re.compile(r"\bis-narrow\b"))
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert page.locator(".activity-panel").evaluate("e => e.scrollWidth <= e.clientWidth")
            # Narrow workspaces put the actions directly below the view buttons.
            views = page.get_by_role("navigation", name="活动工作区")
            tools = page.locator(".workspace-tools")
            views.scroll_into_view_if_needed()
            assert tools.evaluate("""el => {
                const actions = el.getBoundingClientRect();
                const tabs = document.querySelector('.view-line').getBoundingClientRect();
                return actions.top >= tabs.bottom && actions.top - tabs.bottom < 12;
            }""")
            for name in ["正式活动", "我的草稿", "已送审", "新建活动", "列表设置和键盘操作"]:
                group = tools if name in ["新建活动", "列表设置和键盘操作"] else views
                control = group.get_by_role("button", name=name, exact=True)
                expect(control).to_be_visible()
                if name != "列表设置和键盘操作":
                    expect(control).to_contain_text(name)
                control.focus()
                expect(control).to_be_focused()
                assert control.evaluate("""el => {
                    const r = el.getBoundingClientRect();
                    return r.left >= 0 && r.right <= innerWidth && r.width >= 44 && r.height >= 44
                      && el.scrollWidth <= el.clientWidth + 1
                      && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
                }"""), (name, width)
        page.set_viewport_size({"width": 1440, "height": 900})
        expect(page.locator(".mobile-bottom")).to_have_count(0)
        # Desktop retains a single bar, with different heights for tabs and tools.
        assert page.locator(".workspace-tools").evaluate("""el => {
            const actions = el.getBoundingClientRect();
            const tabs = document.querySelector('.view-line').getBoundingClientRect();
            return Math.abs(actions.y + actions.height / 2 - tabs.y - tabs.height / 2) < 12;
        }""")
        expect(title).to_be_visible()
        expect(action).to_be_visible()
        assert action.evaluate("e => getComputedStyle(e.closest('td')).position") == "sticky"
        more.click()
        expect(edit).to_be_visible()
        edit.click(trial=True)
        page.keyboard.press("Escape")
        title.hover()
        expect(title).to_have_css("color", "rgb(196, 0, 27)")
        page.mouse.move(1, 1)
        expect(title).to_have_css("color", "rgb(20, 32, 58)")
        # Same title and leaf department. Only the parent paths distinguish these results.
        fixture.compare = True
        search = page.locator("#activity-search")
        summary = page.locator(".result-summary")
        expect(summary).to_contain_text("当前可见")
        search.fill("测试")
        expect(page.locator(".unapplied")).to_be_visible()
        expect(summary).not_to_contain_text("测试")
        search.press("Enter")
        expect(summary).to_contain_text("名称含“测试”")
        expect(page.locator(".el-table tbody .activity-dept")).to_have_text(["北区 / 培训组", "南区 / 培训组"])
        first = page.locator('[data-activity-row="fixture-activity"]')
        second = page.locator('[data-activity-row="southern-activity"]')
        first.press("ArrowDown")
        expect(second).to_be_focused()
        mine = page.get_by_role("checkbox", name=re.compile("我发布的"))
        mine.press("Space")
        expect(first).to_have_count(0)
        expect(second).to_be_visible()
        expect(summary).to_contain_text("本人发起")
        assert fixture.queries[-1]["initiatedByMe"] == ["true"]
        assert fixture.queries[-1]["q"] == ["测试"] and fixture.queries[-1]["page"] == ["1"]
        mine.press("Space")
        expect(first).to_be_visible()
        assert "initiatedByMe" not in fixture.queries[-1]
        department = page.locator(".dept-choice input[role=combobox]")
        department.fill("培训组")
        expect(page.get_by_role("option", name="南区 / 培训组", exact=True)).to_be_visible()
        with page.expect_request(lambda r: "organizationId=organization-fixture-0001" in r.url):
            page.get_by_role("option", name="北区 / 培训组", exact=True).click()
        expect(second).to_have_count(0)
        expect(title).to_be_visible()
        expect(summary).to_contain_text("北区 / 培训组")
        page.get_by_role("checkbox", name="包含下级部门").press("Space")
        expect(summary).to_contain_text("含下级")
        assert fixture.queries[-1]["includeDescendants"] == ["true"]
        fixture.fail_page = True
        page.locator(".activity-pages .btn-next").click()
        retry = page.get_by_role("button", name="重新加载", exact=True)
        expect(retry).to_be_visible()
        expect(page.locator("[data-activity-row]")).to_have_count(0)
        expect(search).to_have_value("测试")
        failed = fixture.queries[-1]
        assert failed["page"] == ["2"]
        fixture.fail_page = False
        retry.press("Enter")
        expect(first).to_be_visible()
        expect(summary).to_be_focused()
        assert fixture.queries[-1] == failed
        first.press("Enter")
        expect(page.get_by_role("heading", name="测试活动标题")).to_be_visible()
        page.get_by_role("button", name="返回活动列表", exact=True).press("Enter")
        expect(first).to_be_focused()
        expect(search).to_have_value("测试")
        expect(summary).to_contain_text("含下级")
        assert fixture.queries[-1] == failed
        assert fixture.reads_by_activity == ["/api/admin/v1/activities/fixture-activity",
                                             "/api/admin/v1/activities/fixture-activity/positions"]
        next_event = page.locator('[data-activity-row="next-event"]')
        first.press("ArrowDown")
        expect(next_event).to_be_focused()
        for width in [1440, 360]:
            page.set_viewport_size({"width": width, "height": 844})
            expect(page.locator(".mobile-bottom")).to_have_count(2 if width == 360 else 0)
            expect(next_event).to_contain_text("现场医疗保障组")
            assert next_event.evaluate("""e => e.scrollHeight <= e.clientHeight + 1
                && e.scrollWidth <= e.clientWidth + 1""")
        page.set_viewport_size({"width": 1440, "height": 900})
        fixture.reads_by_activity.clear()
        fixture.compare = False
        with page.expect_request(lambda r: "/api/admin/v1/activities?" in r.url and "organizationId" not in r.url):
            page.get_by_role("button", name="重置", exact=True).click()
        expect(title).to_be_visible()
        expect(search).to_be_focused()
        assert not {"q", "organizationId", "includeDescendants", "initiatedByMe"}.intersection(fixture.queries[-1])
        page.get_by_role("button", name="我的草稿", exact=True).click()
        expect(page.locator(".result-empty")).to_contain_text("还没有自己的草稿")
        page.get_by_role("button", name="正式活动", exact=True).click()
        expect(title).to_be_visible()
        link = page.get_by_role("link", name="待完结活动", exact=True)
        expect(link).to_be_visible()
        link.click(trial=True)
        target = link.get_attribute("href")
        assert "statusCode=published" in target and "phase=ended" in target
        link.click()
        expect(title).to_be_visible()
        expect(page.get_by_role("link", name="全部已发布活动", exact=True)).to_be_visible()
        page.get_by_role("link", name="全部已发布活动", exact=True).click()
        page.set_viewport_size({"width": 390, "height": 844})
        expect(page.locator(".mobile-bottom")).to_be_visible()
        # The layout scrolls inside its own container. Focusing a visible row
        # alone would still pass if that container jumped back to the top.
        fixture.scroll_case = True
        page.reload()
        for width, back in [(390, False), (390, True), (1300, False), (1300, True)]:
            page.set_viewport_size({"width": width, "height": 844 if width == 390 else 809})
            expect(page.locator("[data-activity-row]")).to_have_count(10)
            expect(page.locator(".el-table .el-loading-mask")).to_be_hidden()
            # Element Plus replaces the responsive rows on resize. Set the
            # test offset on the target layout, not the outgoing one.
            expect(page.locator(".mobile-bottom")).to_have_count(10 if width == 390 else 0)
            expect(page.locator(".activity-table thead")).to_have_count(0 if width == 390 else 1)
            anchor = page.locator('[data-activity-row="fixture-activity"]')
            expect(anchor).to_be_visible()
            offset = """e => e.closest('.activity-workspace').closest('.el-scrollbar__wrap').scrollTop"""
            anchor.evaluate("e => e.closest('.activity-workspace').closest('.el-scrollbar__wrap').scrollTop = 145")
            assert anchor.evaluate(offset) == 145
            expect(anchor).to_be_in_viewport()
            anchor.press("Enter")
            expect(page.get_by_role("heading", name="测试活动标题")).to_be_visible()
            if back:
                page.go_back()
            else:
                page.get_by_role("button", name="返回活动列表", exact=True).press("Enter")
            expect(anchor).to_be_focused()
            expect(anchor).to_be_in_viewport()
            assert anchor.evaluate(offset) == 145, (width, back, anchor.evaluate(offset))
        assert fixture.reads_by_activity == ["/api/admin/v1/activities/fixture-activity",
                                             "/api/admin/v1/activities/fixture-activity/positions"] * 4
        fixture.reads_by_activity.clear()
        fixture.scroll_case = False
        page.set_viewport_size({"width": 390, "height": 844})
        title.press("Enter")
        expect(page.get_by_role("heading", name="测试活动标题")).to_be_visible()
        show_jobs = page.get_by_role("button", name="查看岗位", exact=True)
        expect(show_jobs).to_be_visible()
        show_jobs.press("Enter")
        jobs = page.get_by_role("region", name="活动岗位")
        expect(jobs).to_be_focused()
        job_title = jobs.get_by_role("heading", name="活动岗位", exact=True)
        expect(job_title).to_be_in_viewport()
        assert job_title.evaluate("el => getComputedStyle(el).outlineStyle !== 'none'")
        expect(jobs.get_by_text("现场保障", exact=True)).to_be_visible()
        for value in ["随活动", "5 人"]:
            assert jobs.get_by_text(value, exact=True).evaluate("""el => {
                const r = el.getBoundingClientRect()
                return r.left >= 0 && r.right <= innerWidth && r.width > 0
            }""")
        page.get_by_role("button", name="返回活动列表", exact=True).press("Enter")
        expect(page.locator('[data-activity-row="same-title-other-activity"]')).to_be_visible()
        expect(page.locator("#activity-search")).to_be_focused()
        expect(page.get_by_text("原活动不在本页，已保留筛选条件。", exact=True)).to_be_visible()
        assert fixture.reads_by_activity == ["/api/admin/v1/activities/fixture-activity",
                                             "/api/admin/v1/activities/fixture-activity/positions"]
        assert not page.page_errors()
        for width, mode in [(390, "touch"), (360, "touch"), (1366, "edit"), (1366, "mixed")]:
            check_row_actions(browser, width, mode)
        browser.close()
    print("PASS: narrow title and action reachable; desktop fixed action retained")


if __name__ == "__main__":
    main()
