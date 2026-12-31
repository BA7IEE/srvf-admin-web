#!/usr/bin/env python3
"""Local UI/contract fixture test. ALL /api requests are intercepted; no real DB writes.

Run against this worktree's pnpm dev:
  RP_BASE=http://127.0.0.1:8848 uv run --offline --with playwright python tests/render/simple_activity_render_pass.py
This is not a live backend integration test. Covers template defaults, new location visibility and previously restricted places.
"""
import copy
import json
import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("RP_BASE", "http://127.0.0.1:8848")
SHOTS = Path(os.environ.get("RP_SHOT_DIR", "/tmp/srvf-simple-render"))
LIST = "/srvf/activities-domain/activities"
ID = "activity-fixture-0001"
MULTI = "activity-multi-0002"
ORG = "organization-fixture-0001"
TEMPLATE = "template-version-fixture-0001"
NOW = "2026-12-01T01:00:00.000Z"


def iso_shift(value, minutes):
    return (datetime.fromisoformat(value.replace("Z", "+00:00")) + timedelta(minutes=minutes)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def snapshot(body):
    return {
        "activityId": ID, "title": body["title"], "organizationId": ORG,
        "activityTypeCode": "training", "allocationModeCode": "first_come",
        "startAt": body["startAt"], "endAt": body["endAt"], "location": body["location"],
        "isOnline": body["isOnline"],
        "instance": {"gradeCodes": body.get("instance", {}).get("gradeCodes", []), "capacity": 12, "registrationDeadline": None, "description": None, "registrationNotes": "带水", "visibilityCode": "department", "defaultLocationRequired": False},
        "statusCode": "draft", "review": None, "editable": True, "draftHash": "a" * 64,
        "selectedTemplateVersionId": TEMPLATE, "definitionHash": "b" * 64,
        "session": {"id": "session-fixture-0001", "code": "main", "name": "本次活动", "startAt": body["startAt"], "endAt": body["endAt"], "capacity": 12,
                    "checkInOpenAt": iso_shift(body["startAt"], -30), "checkInCloseAt": body["startAt"],
                    "checkOutOpenAt": body["endAt"], "checkOutCloseAt": iso_shift(body["endAt"], 30), "preparationStartAt": None},
        "position": {"id": "position-fixture-0001", "code": "participant", "name": "参与者", "attendanceRoleCode": "participant", "capacity": 12, "startAt": None, "endAt": None},
        "places": [
            {"roleCode": "primary", "visibilityCode": body["defaultPlaceVisibilityCode"], "inline": {"name": body["location"], "addressText": body["location"], "checkInEligible": False}},
            {"roleCode": "meeting", "visibilityCode": "staff", "inline": {"name": "集合点", "addressText": "东门", "instruction": "请保留这段说明", "checkInEligible": True, "radiusMeters": 50, "coordinate": {"longitude": 112.5, "latitude": 23.5, "coordinateSystemCode": "gcj02"}}}
        ], "policies": []
    }


class Fixture:
    def __init__(self):
        self.user = "organizer-fixture"
        self.member = "member-fixture-0001"
        self.origin = BASE
        self.multi = False
        self.permissions = ["activity.create.record", "activity.update.record"]
        self.org_mode = "ok"
        self.template_mode = "ok"
        self.held_template = None
        self.create_mode = "ok"
        self.save_mode = "ok"
        self.draft = None
        self.creates = []
        self.saves = []
        self.reads = []
        self.unexpected = []
        self.get_fail = False
        self.before_save_response = None
        self.draft_pages = []

    def route(self, route):
        request = route.request
        url = urlsplit(request.url)
        if url.netloc != urlsplit(self.origin).netloc:
            return route.abort("blockedbyclient")
        path = url.path
        if not path.startswith("/api/"):
            return route.continue_()
        method = request.method
        self.reads.append((method, path))
        def ok(data, status=200):
            route.fulfill(status=status, content_type="application/json", body=json.dumps({"code": 0, "message": "ok", "data": data}))
        def fail(code, message, status=403):
            route.fulfill(status=status, content_type="application/json", body=json.dumps({"code": code, "message": message}))
        if path == "/api/auth/v1/login":
            return ok({"accessToken": "fixture-only-token", "tokenType": "Bearer", "expiresIn": "2h", "refreshToken": "fixture-refresh", "refreshExpiresAt": "2099-01-01T00:00:00.000Z"})
        if path == "/api/admin/v1/me":
            return ok({"userId": self.user, "username": "fixture", "email": None, "nickname": "测试组织者", "avatarKey": None, "role": "ADMIN" if self.multi else "USER", "status": "ACTIVE", "lastLoginAt": None, "memberId": self.member})
        if path == "/api/system/v1/authz/me/effective-permissions":
            return ok({"permissions": self.permissions})
        if path.endswith("/activity-type-options"):
            return ok([{"code": "training", "label": "培训活动"}])
        if path.endswith("/organization-options"):
            if self.org_mode == "denied": return fail(20019, "当前身份不是有效正式成员")
            if self.org_mode == "other":
                return ok([{"organizationId":"other-organization","name":"第二组织","pathLabel":"测试队 / 第二组织","source":"membership","membershipType":"PRIMARY"}])
            return ok([] if self.org_mode == "empty" else [{"organizationId": ORG, "name": "测试组织", "pathLabel": "测试队 / 测试组织", "source": "membership", "membershipType": "PRIMARY"}])
        if path.endswith("/template-version-options"):
            if self.template_mode == "error": return fail(50300, "模板服务暂不可用", 503)
            query = parse_qs(urlsplit(request.url).query)
            assert query["organizationId"] == [ORG]
            if self.template_mode == "held":
                self.held_template = route
                return
            page = int(query.get("page", [1])[0])
            template = {"id": TEMPLATE if page == 1 else "template-version-fixture-0002", "code": "basic", "name": "常规培训", "version": page,
                        "schemaVersion": 5, "definitionHash": "b" * 64, "statusCode": "active", "activityTypeCode": "training", "visibilityCode": "department",
                        "family": {"id": "family-fixture-0001", "code": "training", "name": "培训活动", "categoryCode": "routine"},
                        "effectiveFrom": NOW, "effectiveTo": None, "createdAt": NOW, "updatedAt": NOW}
            return ok({"items": [] if self.template_mode == "empty" else [template], "total": 0 if self.template_mode == "empty" else 21, "page": page, "pageSize": 20})
        if path.endswith("/from-template") and method == "POST":
            body = request.post_data_json
            assert set(body) == {"title", "organizationId", "startAt", "endAt", "location", "templateVersionId", "operationKey", "defaultPlaceVisibilityCode", "instance", "isOnline"}
            assert body["isOnline"] and body["defaultPlaceVisibilityCode"] == "public"
            assert body["instance"] == {"visibilityCode": "department", "defaultLocationRequired": False,
                                        "gradeCodes": ["level-" + str(n) for n in range(1, 8)]}
            self.creates.append(body)
            if self.draft is None: self.draft = snapshot(body)
            if self.create_mode == "lost":
                self.create_mode = "ok"
                return route.abort("failed")
            return ok({"activityId": ID, "createdAt": NOW, "createdStatusCode": "draft", "replayed": len(self.creates) > 1}, 201)
        if path == f"/api/admin/v1/activities/{ID}/simple-draft":
            if method == "GET":
                if self.user != "organizer-fixture": return fail(40400, "暂时无法读取", 404)
                if self.get_fail: return fail(40400, "暂时无法读取", 404)
                return ok(copy.deepcopy(self.draft))
            if method == "PUT":
                body = request.post_data_json
                self.saves.append(body)
                assert set(body) == {"title", "organizationId", "startAt", "endAt", "location", "isOnline", "expectedDraftHash", "instance", "places"}
                assert set(body["instance"]) == {"capacity", "registrationDeadline", "description", "registrationNotes"}
                assert body["places"][1:] == self.draft["places"][1:]
                if self.save_mode == "stale":
                    self.draft["title"] = "其他人修改后的标题"
                    self.draft["draftHash"] = "c" * 64
                    return fail(20255, "草稿指纹已过期", 409)
                if self.save_mode == "denied": return fail(30100, "没有对应组织的修改权限")
                assert body["expectedDraftHash"] == self.draft["draftHash"]
                assert body["isOnline"] is True
                assert body["places"][0]["visibilityCode"] == self.draft["places"][0]["visibilityCode"]
                self.draft["instance"].update(body["instance"])
                for key in ("title", "organizationId", "startAt", "endAt", "location", "isOnline", "places"):
                    self.draft[key] = copy.deepcopy(body[key])
                self.draft["draftHash"] = "d" * 64
                self.draft["session"].update(startAt=body["startAt"], endAt=body["endAt"], capacity=body["instance"]["capacity"])
                self.draft["position"]["capacity"] = body["instance"]["capacity"]
                if self.save_mode == "lost":
                    self.save_mode = "ok"
                    return route.abort("failed")
                if self.save_mode == "lost-other":
                    self.draft["title"] = "读回时已有其他修改"
                    self.save_mode = "ok"
                    return route.abort("failed")
                if self.before_save_response:
                    self.before_save_response()
                return ok(copy.deepcopy(self.draft))
        if self.multi and method == "GET":
            draft = {**self.draft, "id": MULTI, "updatedAt": NOW, "title": "第二页的多场草稿",
                     "initiatorMemberId": "member-fixture-0001", "statusCode": "draft"}
            if path == f"/api/app/v1/my/managed-activities/{MULTI}":
                return ok({"activity": draft, "initiator": {"id": draft["initiatorMemberId"]},
                           "counts": {"sessions": 2}, "publishReview": {"status": "returned"}})
            if path == "/api/admin/v1/activities":
                query = parse_qs(url.query)
                current, size = int(query["page"][0]), int(query["pageSize"][0])
                if query["statusCode"] != ["draft"]:
                    return ok({"items": [], "page": current, "total": 0, "pageSize": size})
                assert query["initiatedByMe"] == ["true"]
                self.draft_pages.append(current)
                items = [dict(draft, id=f"other-{i}", title=f"其他草稿 {i}") for i in range(10)] + [draft]
                return ok({"items": items[(current-1)*size:current*size], "page": current, "total": len(items), "pageSize": size})
            if path == f"/api/admin/v1/activities/{MULTI}":
                return ok(draft)
            if path == f"/api/admin/v1/activities/{MULTI}/simple-draft":
                self.unexpected.append((method, path))
                return fail(20004, "单场表单不能查看多场草稿", 404)
            if path == "/api/app/v1/my/managed-activities":
                query = parse_qs(url.query)
                current, size = int(query["page"][0]), int(query["pageSize"][0])
                items = [{"activityId": f"other-{i}", "relationship": "initiator", "title": f"其他草稿 {i}",
                          "startAt": draft["startAt"], "endAt": draft["endAt"], "statusCode": "draft"} for i in range(10)]
                items.append(dict(items[0],activityId=MULTI,title=draft["title"]))
                return ok({"items": items[(current-1)*size:current*size], "page": current, "total": len(items), "pageSize": size})
        if path == f"/api/app/v1/my/managed-activities/{ID}" and method == "GET":
            return fail(20004, "不可通过队员端读取此活动", 404)
        if path == "/api/app/v1/my/managed-activities" and method == "GET":
            query = parse_qs(url.query)
            assert query["statusCode"] == ["draft"]
            if self.get_fail: return fail(40400, "暂时无法读取", 404)
            rows = []
            if self.draft and self.user == "organizer-fixture" and self.draft["statusCode"] == "draft":
                rows.append({"activityId": ID, "relationship": "initiator", "title": self.draft["title"], "statusCode": "draft",
                             "startAt": self.draft["startAt"], "endAt": self.draft["endAt"]})
            return ok({"items": rows, "total": len(rows), "page": 1, "pageSize": int(query["pageSize"][0])})
        if path == "/api/admin/v1/activities" and method == "GET":
            # Ordinary USER cannot see a draft in the legacy list.
            return ok({"items": [], "total": 0, "page": 1, "pageSize": 10})
        if method == "GET" and ("dictionar" in path or "options" in path): return ok([])
        if method == "GET": return ok({"items": [], "total": 0, "page": 1, "pageSize": 10})
        self.unexpected.append((method, path))
        return route.abort("blockedbyclient")


def field(page, label):
    return page.locator(".el-form-item").filter(has=page.locator("label", has_text=label)).locator("input").first


def date_field(page, label, value):
    target = field(page, label)
    target.fill(value)
    target.press("Tab")


def choose(page, label, option):
    page.locator(".el-form-item").filter(has=page.locator("label", has_text=label)).locator(".el-select").click()
    page.get_by_role("option", name=option, exact=True).click()


def shot(page, name):
    page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def check_immediate_resume(page, entry, form, fixture):
    # A is already written with a lost reply. B is still local. The first action
    # after focus returns must mount one fresh form, never match the outgoing DOM.
    title = "联合训练和应急通信保障跨区域协同实战演练" * 4
    field(page, "活动标题").fill(title)
    resume = entry.get_by_role("button", name="继续上次创建", exact=True)
    for action in ("Enter", "Space", "mouse", "repeat"):
        reads = sum(path.endswith("/organization-options") for _, path in fixture.reads)
        previous = form.element_handle()
        # Check at focus return, before a later poll could miss a hidden editor containing the old input.
        closed = resume.evaluate_handle("""(entry, previous) => {
          const result = {}
          entry.addEventListener('focus', () => queueMicrotask(() => {
            result.detached = !previous.isConnected
          }), { once: true })
          return result
        }""", previous)
        form.get_by_role("button", name="稍后再填", exact=True).click()
        expect(resume).to_be_focused()
        if action == "mouse":
            point = resume.bounding_box()
            page.mouse.click(point["x"] + point["width"] / 2, point["y"] + point["height"] / 2)
        elif action == "repeat":
            page.keyboard.down("Enter")
            page.keyboard.down("Enter")
            page.keyboard.up("Enter")
        else:
            page.keyboard.press(action)
        expect(form.get_by_text("原记录已保留", exact=False)).to_be_focused()
        assert closed.evaluate("result => result.detached")
        assert not previous.evaluate("el => el.isConnected")
        expect(form).to_have_count(1)
        expect(field(page, "活动标题")).to_have_value(title)
        expect(form).to_contain_text("测试队 / 第二组织")
        expect(form).to_contain_text("仅本机保存")
        assert sum(path.endswith("/organization-options") for _, path in fixture.reads) == reads + 1
        assert len(fixture.creates) == 1 and not fixture.saves
        print("PASS first resume with one fresh identity check", page.viewport_size["width"], action)


def main():
    SHOTS.mkdir(parents=True, exist_ok=True)
    f = Fixture()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("RP_CHROMIUM", "/usr/bin/chromium"), headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 1000}, timezone_id="America/Los_Angeles", service_workers="block")
        context.route("**/*", f.route)
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.on("dialog", lambda dialog: dialog.accept())
        page.goto(BASE + "/#/login")
        page.get_by_placeholder("账号").fill("fixture")
        page.get_by_placeholder("密码").fill("Fixture123456")
        page.get_by_role("button", name="登录", exact=True).click()
        page.wait_for_url(lambda u: "/login" not in u)
        expect(page.get_by_role("heading", name="开始工作")).to_be_visible()
        page.get_by_role("link", name="活动列表", exact=True).click()
        page.wait_for_url("**" + LIST)
        entry = page.get_by_test_id("simple-entry")
        expect(entry.get_by_role("button", name="新建活动", exact=True)).to_be_enabled()
        # The workbench shortcut leaves no original button in the new route.
        for postpone in (False, True):
            page.get_by_role("link", name="审批工作台", exact=True).click()
            workbench = page.locator(".task-queue")
            expect(workbench.get_by_role("heading", name="工作台待办列表", exact=True)).to_be_visible()
            workbench.get_by_role("button", name="新建活动", exact=True).click()
            page.wait_for_url("**" + LIST + "?create=1")
            expect(field(page, "活动标题")).to_be_editable()
            if postpone:
                field(page, "活动标题").fill("快捷入口暂存")
                page.get_by_role("button", name="稍后再填", exact=True).click()
                expect(entry.get_by_role("button", name="继续上次创建", exact=True)).to_be_focused()
                page.keyboard.press("Enter")
                expect(field(page, "活动标题")).to_have_value("快捷入口暂存")
                page.get_by_role("button", name="放弃填写", exact=True).click()
                expect(page.get_by_role("button", name="继续编辑", exact=True)).to_be_focused()
                page.get_by_role("button", name="确认放弃", exact=True).click()
            else:
                page.keyboard.press("Escape")
                expect(entry.get_by_role("button", name="新建活动", exact=True)).to_be_focused()
            expect(page.get_by_test_id("simple-create")).to_have_count(0)
            assert not f.creates
        menu = page.get_by_role("menubar")
        menu.get_by_role("link", name="审批工作台", exact=True).click()
        expect(page.get_by_role("heading", name="工作台待办列表")).to_be_visible()
        expect(entry).to_have_count(0)
        menu.get_by_role("link", name="活动列表", exact=True).click()
        page.wait_for_url("**" + LIST)
        expect(entry.get_by_role("button", name="新建活动", exact=True)).to_be_enabled()
        f.org_mode = "empty"
        entry.get_by_role("button", name="新建活动", exact=True).evaluate("b => { b.click(); b.click(); }")
        expect(page.get_by_test_id("simple-create")).to_have_count(1)
        expect(page.get_by_text("当前没有可发起的组织。", exact=False)).to_be_visible()
        page.get_by_role("button", name="取消", exact=True).click()
        f.org_mode = "denied"
        expect(entry.get_by_role("button", name="新建活动", exact=True)).to_be_enabled()
        entry.get_by_role("button", name="新建活动", exact=True).click()
        expect(page.get_by_text("当前账号不能发起活动", exact=False)).to_be_visible()
        f.org_mode = "ok"
        f.template_mode = "error"
        page.get_by_role("button", name="重新核对资格").click()
        expect(page.get_by_text("当前账号不能发起活动", exact=False)).not_to_be_visible()
        expect(page.get_by_test_id("simple-create")).to_contain_text("测试队 / 测试组织")
        form = page.get_by_test_id("simple-create")
        page.wait_for_load_state("networkidle")
        assert not any(path.endswith("/template-version-options") for _, path in f.reads)
        expect(form.get_by_text("承办组织", exact=True)).to_have_count(1)
        expect(page.get_by_role("dialog", name="新建活动", exact=True)).to_be_visible()
        expect(form.get_by_role("radio", name="直接创建")).to_be_focused()
        expect(page.get_by_role("radio", name="直接创建")).to_be_checked()
        expect(form).not_to_contain_text("没有可用模板")
        expect(form).not_to_contain_text("模板暂时读不到")
        page.get_by_text("使用模板", exact=True).click()
        expect(page.get_by_text("服务暂时不可用，请稍后再试", exact=True)).to_be_visible()
        expect(page.get_by_text("模板暂时读不到，可以直接创建。", exact=True)).to_be_visible()
        f.template_mode = "empty"
        page.get_by_role("button", name="重试模板加载").click()
        expect(page.get_by_text("还没有可用模板", exact=False)).to_be_visible()
        expect(page.get_by_text("还没有可用模板", exact=False)).to_be_focused()
        assert sum(path.endswith("/template-version-options") for _, path in f.reads) == 2
        page.get_by_text("直接创建", exact=True).click()
        expect(page.get_by_role("radio", name="直接创建")).to_be_checked()
        expect(form).not_to_contain_text("还没有可用模板")
        expect(form.get_by_text("活动类型", exact=True)).to_be_visible()
        expect(form.get_by_role("button", name="创建草稿")).to_be_enabled()
        f.template_mode = "error"
        page.get_by_text("使用模板", exact=True).click()
        retry_templates = form.get_by_role("button", name="重试模板加载")
        retry_templates.click()
        expect(retry_templates).to_be_focused()
        f.template_mode = "ok"
        retry_templates.press("Enter")
        template_picker = form.locator(".el-form-item").filter(has=page.locator("label", has_text="常用模板")).get_by_role("combobox")
        expect(template_picker).to_be_focused()
        expect(template_picker).to_have_attribute("aria-expanded", "false")
        assert not f.creates
        page.get_by_text("直接创建", exact=True).click()
        more = page.get_by_role("button", name="更多设置（选填）", exact=True)
        expect(page.get_by_text("队员等级限制", exact=True)).not_to_be_visible()
        more.click()
        expect(page.get_by_text("当前选择：不限", exact=True)).to_be_visible()
        expect(page.get_by_test_id("simple-create")).to_contain_text("全队可见")
        page.get_by_role("button", name="取消", exact=True).click()
        expect(form).not_to_be_visible()
        # A closed editor must not leave input controls behind in the outgoing dialog.
        assert not form.locator("input, textarea, [contenteditable]").count()
        f.template_mode = "ok"
        expect(entry.get_by_role("button", name="新建活动", exact=True)).to_be_enabled()
        entry.get_by_role("button", name="新建活动", exact=True).click()
        submit = page.get_by_role("button", name="创建草稿")
        submit.click()
        expect(page.get_by_text("请选择活动类型", exact=True).last).to_be_visible()
        assert not f.creates
        expect(page.get_by_test_id("simple-create")).to_contain_text("测试队 / 测试组织")
        # A response from a previous template selection cannot replace a later result.
        f.template_mode = "held"
        with page.expect_request("**/template-version-options?*"):
            page.get_by_text("使用模板", exact=True).click()
        expect(form).to_contain_text("正在查询常用模板")
        page.get_by_text("直接创建", exact=True).click()
        expect(form).not_to_contain_text("正在查询常用模板")
        f.template_mode = "ok"
        page.get_by_text("使用模板", exact=True).click()
        expect(form.locator(".el-pagination .btn-next")).to_be_enabled()
        assert f.held_template is not None
        with page.expect_response("**/template-version-options?*"):
            f.held_template.fulfill(status=200, json={"code":0,"data":{"items":[],"total":0,"page":1,"pageSize":20}})
        page.wait_for_load_state("networkidle")
        expect(form).not_to_contain_text("还没有可用模板")
        expect(page.get_by_role("radio", name="使用模板")).to_be_checked()
        page.get_by_test_id("simple-create").locator(".el-pagination .btn-next").click()
        choose(page, "常用模板", "第 21 项 · 培训活动 · 常规培训（第 2 版）")
        page.get_by_test_id("simple-create").locator(".el-pagination .btn-prev").click()
        choose(page, "常用模板", "第 1 项 · 培训活动 · 常规培训（第 1 版）")
        assert "URE-0001" not in page.locator("body").inner_text()
        field(page, "活动标题").fill("周末急救培训")
        for key in ("Enter", "Escape"):
            expect(page.get_by_role("button", name="取消", exact=True)).to_have_count(0)
            page.get_by_role("button", name="放弃填写", exact=True).click()
            keep = page.get_by_role("button", name="继续编辑", exact=True)
            expect(keep).to_be_focused()
            page.keyboard.press(key)
            expect(keep).not_to_be_visible()
            expect(field(page, "活动标题")).to_have_value("周末急救培训")
            assert not f.creates
        for close in ("button", "escape"):
            if close == "button":
                page.get_by_test_id("simple-create").locator("xpath=ancestor::*[@role='dialog']").locator(".el-dialog__headerbtn").click()
            else:
                page.keyboard.press("Escape")
            expect(keep).to_be_focused()
            page.keyboard.press("Escape")
            expect(keep).not_to_be_visible()
            expect(field(page, "活动标题")).to_have_value("周末急救培训")
            assert not f.creates
        page.get_by_role("button", name="稍后再填", exact=True).click()
        entry.get_by_role("button", name="继续上次创建", exact=True).click()
        expect(field(page, "活动标题")).to_have_value("周末急救培训")
        expect(page.get_by_test_id("simple-create")).to_contain_text("仅本机")
        expect(page.get_by_role("radio", name="使用模板")).to_be_checked()
        expect(page.get_by_role("dialog", name="新建活动", exact=True)).to_be_visible()
        expect(page.get_by_role("radio", name="使用模板")).to_be_focused()
        assert not f.creates
        date_field(page, "开始时间", "2026-12-01 09:00")
        date_field(page, "结束时间", "2026-12-02 11:00")
        more.click()
        page.get_by_role("button", name="仅正式队员", exact=True).click()
        expect(page.get_by_text("当前选择：仅正式队员", exact=True)).to_be_visible()
        expect(page.get_by_test_id("simple-create")).to_contain_text("仅本部门可见")
        expect(page.get_by_text("地点对谁可见", exact=True)).to_have_count(0)
        page.get_by_text("线上活动", exact=True).click()
        page.get_by_label("线上参与方式", exact=True).fill("演练线上会议")
        date_field(page, "报名截止", "2026-12-02 11:01")
        submit.click()
        expect(page.get_by_text("报名截止时间不能晚于活动结束", exact=True)).to_be_visible()
        assert not f.creates
        date_field(page, "报名截止", "2026-12-01 09:01")
        expect(field(page, "报名截止")).to_have_value("2026-12-01 09:01")
        field(page, "报名截止").fill("")
        field(page, "报名截止").press("Tab")
        shot(page, "01-create")
        f.create_mode = "lost"
        submit.evaluate("b => { b.click(); b.click(); }")
        expect(page.get_by_text("还不能确定草稿是否创建成功", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="用原操作重试")).to_be_enabled()
        assert len(f.creates) == 1
        assert f.creates[0]["startAt"] == NOW
        assert f.creates[0]["endAt"] == "2026-12-02T03:00:00.000Z"
        page.get_by_role("button", name="暂时关闭，稍后确认").click()
        page.reload()
        entry.get_by_role("button", name="继续上次创建", exact=True).click()
        recovery = page.get_by_test_id("simple-create")
        expect(recovery).to_contain_text("还不能确定草稿是否创建成功")
        expect(recovery).not_to_contain_text("操作号")
        expect(recovery).not_to_contain_text("周末急救培训")
        expect(recovery).not_to_contain_text("演练线上会议")
        expect(field(page, "活动标题")).to_have_count(0)
        expect(recovery.locator("input, textarea, [contenteditable]")).to_have_count(0)
        drafts_action = recovery.get_by_role("button", name="查看我的草稿")
        expect(drafts_action).to_be_focused()
        # The list shortcut and immediate re-open must not let a prior dialog close the current one.
        drafts_action.click()
        expect(page.get_by_role("button", name="我的草稿", exact=True)).to_be_focused()
        expect(page.get_by_role("link", name="周末急救培训", exact=True)).to_be_visible()
        entry.get_by_role("button", name="继续上次创建", exact=True).click()
        expect(drafts_action).to_be_focused()
        page.wait_for_load_state("networkidle")
        expect(drafts_action).to_be_focused()
        expect(field(page, "活动标题")).to_have_count(0)
        assert len(f.creates) == 1 and f.creates[0]["templateVersionId"] == TEMPLATE
        # An outstanding A and a local B share one dialog, never the body or the request.
        f.org_mode = "other"
        page.reload()
        entry.get_by_role("button", name="继续上次创建", exact=True).click()
        expect(recovery).to_contain_text("不能在原承办组织发起活动")
        expect(recovery.get_by_role("button", name="用原操作重试")).to_have_count(0)
        expect(recovery.get_by_role("button", name="移除本机记录")).to_have_count(0)
        template_reads = sum(path.endswith("/template-version-options") for _, path in f.reads)
        another = recovery.get_by_role("button", name="另建活动", exact=True)
        another.scroll_into_view_if_needed()
        point = another.bounding_box()
        assert point
        page.mouse.dblclick(point["x"] + point["width"] / 2, point["y"] + point["height"] / 2, delay=100)
        expect(field(page, "活动标题")).to_have_value("")
        expect(recovery.get_by_text("原记录已保留", exact=False)).to_be_focused()
        expect(recovery.locator('[role=combobox][aria-expanded=true]')).to_have_count(0)
        page.keyboard.press("Enter")
        expect(recovery).to_be_visible()
        page.keyboard.press("Escape")
        expect(recovery).not_to_be_visible()
        assert len(f.creates) == 1
        entry.get_by_role("button", name="继续上次创建", exact=True).click()
        expect(recovery).to_contain_text("不能在原承办组织发起活动")
        recovery.get_by_role("button", name="另建活动", exact=True).click()
        expect(field(page, "活动标题")).to_have_value("")
        expect(recovery).to_contain_text("原记录已保留")
        expect(recovery).to_contain_text("测试队 / 第二组织")
        expect(recovery.get_by_role("radio", name="直接创建")).to_be_checked()
        expect(recovery).not_to_contain_text("周末急救培训")
        # Traverse the new form with a real keyboard. A button behind the fixed action bar
        # may still report to_be_visible(), so verify its actual bounds before advancing.
        original_size = page.viewport_size
        page.set_viewport_size({"width": 390, "height": 844})
        field(page, "活动标题").click()
        for _ in range(20):
            page.keyboard.press("Tab")
            focused = page.locator("button:focus")
            if not focused.count():
                continue
            assert focused.evaluate("""async el => {
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
              const body = el.closest('.el-dialog__body')
              const footer = body.querySelector('.create-footer')
              const box = el.getBoundingClientRect()
              return box.top >= body.getBoundingClientRect().top && box.bottom <= footer.getBoundingClientRect().top
            }"""), focused.inner_text()
            if more.evaluate("el => document.activeElement === el"):
                break
        expect(more).to_be_focused()
        assert len(f.creates) == 1
        check_immediate_resume(page, entry, recovery, f)
        page.set_viewport_size(original_size)
        check_immediate_resume(page, entry, recovery, f)
        field(page, "活动标题").fill("第二组织新建")
        recovery.get_by_role("button", name="稍后再填", exact=True).click()
        expect(recovery).not_to_be_visible()
        page.reload()
        entry.get_by_role("button", name="继续上次创建", exact=True).click()
        expect(field(page, "活动标题")).to_have_value("第二组织新建")
        recovery.get_by_role("button", name="查看记录一").click()
        expect(recovery).to_contain_text("不能在原承办组织发起活动")
        expect(recovery.locator("input, textarea, [contenteditable]")).to_have_count(0)
        recovery.get_by_role("button", name="查看记录二").click()
        expect(field(page, "活动标题")).to_have_value("第二组织新建")
        recovery.get_by_role("button", name="放弃填写").click()
        expect(keep).to_be_focused()
        checks_before_discard = sum(path.endswith("/organization-options") for _, path in f.reads)
        page.get_by_role("button", name="确认放弃").click()
        expect(recovery).not_to_be_visible()
        expect(recovery).to_have_count(0)
        assert len(f.creates) == 1
        assert template_reads == sum(path.endswith("/template-version-options") for _, path in f.reads)
        f.org_mode = "ok"
        entry.get_by_role("button", name="继续上次创建", exact=True).click()
        expect(drafts_action).to_be_focused()
        # Only the explicit return to A checks eligibility. Closing B cannot remount A in the old dialog.
        assert sum(path.endswith("/organization-options") for _, path in f.reads) == checks_before_discard + 1
        # A changed binding at the final click cannot resend the old template or show its fields.
        recovery.get_by_role("button", name="用原操作重试").click()
        original_member = f.member
        f.member = "member-rebound-0002"
        recovery.get_by_role("button", name="确认重试", exact=True).click()
        expect(recovery).to_contain_text("登录信息已改变")
        expect(recovery).not_to_contain_text("周末急救培训")
        expect(recovery.locator("input, textarea, [contenteditable]")).to_have_count(0)
        expect(recovery.get_by_role("button", name="确认重试")).to_have_count(0)
        assert len(f.creates) == 1
        f.member = original_member
        page.reload()
        entry.get_by_role("button", name="继续上次创建", exact=True).click()
        expect(drafts_action).to_be_focused()
        # A creation receipt remains historical even if the current activity is published.
        f.draft.update(statusCode="published", editable=False, review={"id": "review-fixture-0001", "status": "approved", "requestType": "initial"})
        retry = recovery.get_by_role("button", name="用原操作重试")
        for key in ("Enter", "Escape"):
            box = retry.bounding_box()
            point = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            page.mouse.click(*point)
            expect(recovery.get_by_role("button", name="返回", exact=True)).to_be_focused()
            expect(page.get_by_role("dialog")).to_have_count(1)
            expect(recovery).to_contain_text("如果上次没建成，这次会用上次填写的内容创建一份草稿")
            expect(recovery).not_to_contain_text("操作号")
            expect(page.get_by_role("button", name="确认重试")).to_be_enabled()
            assert not page.evaluate("([x,y])=>document.elementFromPoint(x,y)?.closest('button')?.innerText.includes('确认重试')",point)
            page.keyboard.press(key)
            expect(retry).to_be_enabled()
            assert len(f.creates) == 1
        retry.click()
        page.get_by_role("button", name="确认重试", exact=True).click()
        page.wait_for_url("**/simple-draft?view=drafts&edit=1")
        expect(page.get_by_role("heading", name="周末急救培训", exact=True)).to_be_visible()
        assert len(f.creates) == 2 and f.creates[0] == f.creates[1]
        expect(page.get_by_test_id("simple-next-step")).to_contain_text("活动已发布")
        expect(page.get_by_role("button", name="编辑活动")).to_have_count(0)
        # Independent editable-draft fixture for the remaining save scenarios.
        f.draft.update(statusCode="draft", editable=True, review=None)
        page.goto(BASE + "/#" + LIST + f"/{ID}/simple-draft?view=drafts")
        page.reload()
        summary = page.get_by_test_id("simple-draft").locator(".detail-compact .el-descriptions")
        for label, value in [("承办组织", "测试队 / 测试组织"), ("发布审核", "尚未提交审核")]:
            cell = summary.get_by_text(label, exact=True).locator("xpath=following-sibling::td[1]")
            expect(cell).to_be_visible()
            expect(cell).to_have_text(value)
        expect(page.get_by_test_id("simple-next-step")).to_contain_text("核对并提交审核")
        assert not any(path == f"/api/admin/v1/activities/{ID}" for _, path in f.reads)
        for heading in ("基本信息", "报名", "签到与考勤", "收尾"):
            expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()
        expect(page.get_by_text("仅正式队员", exact=True)).to_be_visible()
        status_tag = page.get_by_test_id("simple-draft").locator(".cockpit-header__title .el-tag")
        expect(page.locator(".el-tag").filter(has_text="草稿")).to_be_visible()
        expect(status_tag).to_have_count(1)
        expect(status_tag).to_have_text("草稿")
        expect(page.get_by_role("button", name="编辑活动", exact=True)).to_be_enabled()
        shot(page, "02-draft")
        print("PASS create: validation, options recovery, pagination, double-click guard, same-key replay after refresh, current GET overrides historical receipt, own draft route")

        page.get_by_role("button", name="编辑活动").click()
        participation = page.get_by_role("region", name="发布范围与报名")
        expect(participation.get_by_role("radio", name="本部门")).to_be_checked()
        expect(participation.get_by_role("radio", name="开放申请")).not_to_be_checked()
        expect(participation).to_contain_text("原稿未列明报名方式")
        participation.get_by_text("仅受邀人", exact=True).click()
        expect(participation.get_by_role("radio", name="开放申请")).to_be_disabled()
        expect(participation.get_by_role("radio", name="仅限邀请")).to_be_checked()
        participation.get_by_role("radio", name="仅受邀人").press("ArrowLeft")
        expect(participation.get_by_role("radio", name="本部门")).to_be_checked()
        expect(participation.get_by_role("radio", name="开放申请")).to_be_enabled()
        expect(participation.get_by_role("radio", name="仅限邀请")).to_be_checked()
        participation.get_by_text("开放申请", exact=True).click()
        expect(participation.get_by_role("radio", name="开放申请")).to_be_checked()
        expect(participation).to_contain_text("可能通知可见范围内的队员")
        field(page, "活动标题").fill("修改后取消")
        for label, key in [("取消编辑并重新读取", "Enter"), ("返回活动列表", "Escape")]:
            page.get_by_role("button", name=label, exact=True).first.click()
            keep = page.get_by_role("button", name="继续编辑", exact=True)
            expect(keep).to_be_focused()
            page.keyboard.press(key)
            expect(keep).to_be_hidden()
            expect(field(page, "活动标题")).to_have_value("修改后取消")
            assert not f.saves
        page.get_by_role("button", name="取消编辑并重新读取").click()
        page.get_by_role("button", name="放弃本次编辑", exact=True).click()
        expect(page.get_by_role("heading", name="周末急救培训", exact=True)).to_be_visible()
        assert not f.saves
        page.get_by_role("button", name="编辑活动").click()
        expect(field(page, "活动标题")).to_have_value("周末急救培训")
        page.get_by_role("spinbutton", name="名额").fill("8")
        expect(page.get_by_text("当前选择：仅正式队员", exact=True)).to_be_visible()
        page.get_by_role("button", name="保存草稿", exact=True).evaluate("b => { b.click(); b.click(); }")
        expect(page.get_by_text("草稿已保存，请核对活动安排。", exact=True)).to_be_visible()
        assert len(f.saves) == 1 and f.draft["session"]["capacity"] == 8
        assert "registrationModeCode" not in f.saves[0]["instance"]
        assert "visibilityCode" not in f.saves[0]["instance"]
        page.get_by_role("button", name="编辑活动").click()
        field(page, "活动标题").fill("本次尚未覆盖的修改")
        f.save_mode = "stale"
        page.get_by_role("button", name="保存草稿", exact=True).click()
        expect(page.get_by_text("草稿已被其他操作修改", exact=False)).to_be_visible()
        expect(field(page, "活动标题")).to_have_value("本次尚未覆盖的修改")
        expect(page.get_by_role("button", name="保存草稿", exact=True)).to_be_disabled()
        page.get_by_role("button", name="读取当前版本并核对").click()
        expect(page.get_by_text("其他人修改后的标题", exact=True)).to_be_visible()
        shot(page, "03-conflict")
        page.get_by_role("button", name="放弃本次编辑，采用当前版本").click()
        page.get_by_role("button", name="放弃本次编辑", exact=True).click()
        expect(page.get_by_role("heading", name="其他人修改后的标题", exact=True)).to_be_visible()
        print("PASS save: cancel/reopen, full place preservation, capacity sync, duplicate prevention, stale conflict retains edits")

        page.get_by_role("button", name="编辑活动").click()
        field(page, "活动标题").fill("保存响应丢失后读回")
        f.save_mode = "lost"
        page.get_by_role("button", name="保存草稿", exact=True).click()
        expect(page.get_by_text("已读回当前草稿，完整内容与本次保存目标一致。", exact=True)).to_be_visible()
        assert len(f.saves) == 3
        page.get_by_role("button", name="编辑活动").click()
        field(page, "活动标题").fill("不确定结果时保留输入")
        f.save_mode = "lost-other"
        page.get_by_role("button", name="保存草稿", exact=True).click()
        expect(page.get_by_text("读回时已有其他修改", exact=True)).to_be_visible()
        expect(field(page, "活动标题")).to_have_value("不确定结果时保留输入")
        expect(page.get_by_role("button", name="保存草稿", exact=True)).to_be_disabled()
        assert len(f.saves) == 4
        page.get_by_role("button", name="放弃本次编辑，采用当前版本").click()
        page.get_by_role("button", name="放弃本次编辑", exact=True).click()
        page.get_by_role("button", name="编辑活动").click()
        field(page, "活动标题").fill("没有权限时保留输入")
        f.save_mode = "denied"
        page.get_by_role("button", name="保存草稿", exact=True).click()
        expect(page.get_by_text("当前账号暂无此操作权限，请联系管理员开通", exact=False)).to_be_visible()
        expect(field(page, "活动标题")).to_have_value("没有权限时保留输入")
        page.get_by_role("button", name="取消编辑并重新读取").click()
        page.get_by_role("button", name="放弃本次编辑", exact=True).click()
        f.draft["review"] = {"id": "review-fixture-0001", "status": "pending", "requestType": "initial"}
        f.draft["editable"] = False
        page.reload()
        progress = page.get_by_test_id("review-progress")
        expect(progress).to_contain_text("活动尚未发布")
        expect(page.get_by_test_id("simple-next-step")).to_have_count(0)
        expect(page.get_by_role("button", name="编辑活动")).to_have_count(0)
        assert f.draft["statusCode"] == "draft" and not f.draft["editable"]
        expect(status_tag).to_have_count(1)
        expect(status_tag).to_be_visible()
        expect(status_tag).to_have_text("审核中")
        expect(page.locator(".el-tag").filter(has_text="草稿")).to_have_count(0)
        expect(progress.get_by_text("活动尚未发布，暂不可编辑，请等待审核结果。", exact=True)).to_be_visible()
        expect(progress.get_by_role("button", name="刷新审核状态", exact=True)).to_be_enabled()
        expect(page.get_by_role("button", name="刷新状态", exact=True)).to_have_count(0)
        assert page.get_by_test_id("simple-draft").inner_text().count("审核中") == 1
        expect(page.get_by_role("button", name="撤回申请", exact=True)).to_have_count(0)
        shot(page, "04-pending")
        # The server reports the status. There is no withdrawal command on this page.
        pending_draft = copy.deepcopy(f.draft)
        previous_saves = len(f.saves)
        for state in ("withdrawn", "returned"):
            f.draft = copy.deepcopy(pending_draft)
            f.draft["review"]["status"] = state
            f.draft["editable"] = True
            page.reload()
            edit = page.get_by_role("button", name="编辑活动", exact=True)
            expect(edit).to_be_enabled()
            expect(status_tag).to_have_count(1)
            expect(status_tag).to_have_text("草稿")
            expect(summary.get_by_text("暂不可编辑", exact=True)).to_have_count(0)
            edit.click()
            expect(field(page, "活动标题")).to_be_editable()
            expect(field(page, "活动标题")).to_have_value(pending_draft["title"])
            page.get_by_role("button", name="完成编辑", exact=True).click()
            expect(edit).to_be_enabled()
            assert len(f.saves) == previous_saves
            print("PASS", state, "editable, title retained, no unnecessary save")
        f.draft = pending_draft
        page.reload()
        expect(status_tag).to_have_text("审核中")
        expect(page.get_by_role("button", name="编辑活动", exact=True)).to_have_count(0)
        print("PASS recovery: matching/mismatching lost PUT readback without retry; denied save retains input; pending review remains draft and readonly")

        page.get_by_role("button", name="返回活动列表").click()
        work = page.get_by_test_id("activity-workspace")
        recent = work.get_by_role("button", name="我的草稿", exact=True)
        opened = work.get_by_role("link", name="读回时已有其他修改", exact=True)
        def expect_recent_open():
            page.wait_for_url(lambda url: LIST in url and "view=drafts" in url)
            expect(entry.get_by_role("button", name="新建活动", exact=True)).to_be_enabled()
            expect(recent).to_have_attribute("aria-current", "page")
            expect(work).to_be_visible()
        expect_recent_open()
        expect(opened).to_be_visible()
        expect(work.get_by_text("最近打开", exact=True)).to_be_visible()
        reads = len(f.reads)
        f.get_fail = True
        work.get_by_role("button", name="查询", exact=True).click()
        expect(work.get_by_text("未能读取列表", exact=True)).to_be_visible()
        expect(opened).to_have_count(0)
        retry = work.get_by_role("button", name="重新加载", exact=True)
        expect(retry).to_be_visible()
        expect(retry).to_be_enabled()
        assert page.evaluate("Object.keys(localStorage).some(k => k.includes('activity-fixture-0001'))")
        f.get_fail = False
        retry.click()
        expect(opened).to_be_visible()
        assert not any(path.endswith("/simple-draft") for _, path in f.reads[reads:])
        # A /me change does not give the new account access to earlier recovery IDs.
        f.user = "different-user"
        page.reload()
        expect(work.get_by_text("登录信息已改变", exact=False)).to_be_visible()
        expect(opened).to_have_count(0)
        expect(work.get_by_text("最近打开", exact=True)).to_have_count(0)
        f.user = "organizer-fixture"
        page.reload()
        expect_recent_open()
        expect(opened).to_be_visible()
        work.get_by_role("button", name="更多操作 读回时已有其他修改", exact=True).click()
        page.get_by_role("menuitem", name="从最近打开中移除").click()
        page.get_by_role("button", name="确定", exact=True).click()
        expect(work.get_by_text("最近打开", exact=True)).to_have_count(0)
        expect(opened).to_be_visible()
        assert f.draft is not None
        # A different member bound to the same account cannot submit the previous member's form.
        f.draft.update(editable=True, review=None)
        page.goto(BASE + "/#" + LIST + f"/{ID}/simple-draft")
        page.get_by_role("button", name="编辑活动").click()
        field(page, "活动标题").fill("换绑队员后不得保存")
        reads = len(f.reads)
        f.member = "different-member"
        page.get_by_role("button", name="保存草稿", exact=True).click()
        expect(page.get_by_role("button", name="重新加载草稿")).to_be_visible()
        assert "换绑队员后不得保存" not in page.locator("body").inner_text()
        assert not any(method == "PUT" for method, path in f.reads[reads:])
        f.member = "member-fixture-0001"
        page.reload()
        print("PASS same account with a new member cannot reuse another member's saved draft")
        # A cross-tab identity change while PUT is in flight must hide its late response.
        f.draft.update(editable=True, review=None)
        f.save_mode = "ok"
        page.goto(BASE + "/#" + LIST + f"/{ID}/simple-draft")
        page.get_by_role("button", name="编辑活动").click()
        field(page, "活动标题").fill("原账号请求的迟到结果")
        def switch_during_save():
            f.user = "different-user"
            page.evaluate("window.dispatchEvent(new StorageEvent('storage', {key:'user-info'}))")
        f.before_save_response = switch_during_save
        page.get_by_role("button", name="保存草稿", exact=True).click()
        expect(page.get_by_text("登录信息已改变，请重新加载草稿", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="原账号请求的迟到结果", exact=True)).to_have_count(0)
        assert not f.unexpected, f.unexpected
        assert not page_errors, page_errors
        print("PASS entry: legacy list empty, refresh/account isolation, 404 keeps recovery link, removal only local, late response hidden after account switch")
        # 使用新的合成后台身份，自然进入我的草稿第二页，核对直达、关闭、返回和再次续编。
        context.close()
        f.multi = True
        f.user = "organizer-fixture"
        context = browser.new_context(viewport={"width": 1280, "height": 1000}, service_workers="block")
        context.route("**/*", f.route)
        page = context.new_page()
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.goto(BASE + "/#/login")
        page.get_by_placeholder("账号").fill("fixture")
        page.get_by_placeholder("密码").fill("Fixture123456")
        page.get_by_role("button", name="登录", exact=True).click()
        page.get_by_role("link", name="活动列表", exact=True).click()
        page.get_by_role("button", name="我的草稿", exact=True).click()
        work = page.get_by_test_id("activity-workspace")
        expect(work.locator("[data-activity-row]")).to_have_count(10)
        work.locator(".btn-next").click()
        item = work.locator("tr:visible").filter(has_text="第二页的多场草稿")
        expect(item).to_have_count(1)
        title = item.get_by_role("link", name="第二页的多场草稿", exact=True)
        expect(title).to_have_attribute("href", re.compile(MULTI + "/simple-draft"))
        # 原页签可关闭，隐式详情不把私人标题写进持久页签。
        async_url = title.get_attribute("href")
        other = context.new_page()
        other.goto(BASE + "/" + async_url)
        expect(other.get_by_role("heading", name="第二页的多场草稿", exact=True)).to_be_visible()
        expect(other.get_by_text("审核已退回", exact=True)).to_be_visible()
        other.close()
        expect(page.locator(".tags-view .scroll-item").filter(has_text="第二页的多场草稿")).to_have_count(0)
        expect(work.locator(".el-pager .is-active")).to_have_text("2")
        item.get_by_role("button", name="打开草稿", exact=True).click()
        page.wait_for_url(lambda url: MULTI+"/simple-draft" in url and "edit=1" in url)
        expect(field(page, "活动标题")).to_have_value("第二页的多场草稿")
        page.get_by_role("button", name="返回活动列表", exact=True).first.click()
        expect(work.locator(".el-pager .is-active")).to_have_text("2")
        expect(title).to_be_focused()
        expect(item).to_have_count(1)
        work.locator(".btn-prev").click()
        expect(work.locator(".el-pager .is-active")).to_have_text("1")
        expect(item).to_have_count(0)
        work.locator(".btn-next").click()
        expect(work.locator(".el-pager .is-active")).to_have_text("2")
        expect(item).to_have_count(1)
        expect(title).to_be_visible()
        title.click()
        expect(page.get_by_text("审核已退回", exact=True)).to_be_visible()
        page.go_back()
        expect(title).to_be_focused()
        assert 1 in f.draft_pages and 2 in f.draft_pages
        # The previous format has no member binding. It is never an editable form or a retry.
        page.evaluate("""owner => {
            const storageKey = "srvf:simple:v1:" + encodeURIComponent(location.origin) +
                ":admin-v1:" + encodeURIComponent(owner) + ":pending";
            sessionStorage.setItem(storageKey, JSON.stringify({body:{
                operationKey:"legacy-fixture",organizationId:"organization-fixture-0001",
                title:"不能展示的旧输入",location:"不能展示的旧地址",activityTypeCode:"training"
            }}));
        }""", f.user)
        page.reload()
        resume = page.get_by_test_id("simple-entry").get_by_role("button", name="继续上次创建", exact=True)
        recovery = page.get_by_test_id("simple-create")
        expect(resume).to_be_enabled()
        previous = len(f.creates)
        original_member = f.member
        f.member = "rebound-fixture"
        resume.click()
        expect(recovery).to_contain_text("登录信息已改变")
        expect(recovery).not_to_contain_text("不能展示")
        expect(recovery.get_by_role("button", name="移除本机记录")).to_have_count(0)
        expect(recovery.get_by_role("button", name="用原操作重试")).to_have_count(0)
        f.member = original_member
        page.reload()
        resume.click()
        expect(recovery).to_contain_text("无法核对原来的发起人")
        expect(recovery).not_to_contain_text("不能展示")
        expect(recovery.get_by_role("button", name="用原操作重试")).to_have_count(0)
        expect(recovery.get_by_role("button", name="移除本机记录")).to_have_count(0)
        expect(recovery.locator("input, textarea, [contenteditable]")).to_have_count(0)
        # The legacy record also has no proof if the rebind happened BEFORE this login.
        f.member = "rebound-fixture"
        page.reload()
        resume.click()
        expect(recovery).to_contain_text("无法核对原来的发起人")
        expect(recovery).not_to_contain_text("不能展示")
        expect(recovery.get_by_role("button", name="用原操作重试")).to_have_count(0)
        expect(recovery.get_by_role("button", name="移除本机记录")).to_have_count(0)
        expect(recovery.get_by_role("button", name="查看我的草稿")).to_be_focused()
        expect(recovery.get_by_role("button", name="另建活动")).to_be_enabled()
        f.member = original_member
        assert len(f.creates) == previous
        assert not f.unexpected, f.unexpected
        assert not page_errors, page_errors
        print("PASS multi-session draft: verified returned status on detail, owner edit, page 2 and focus restored without duplicates")
        print(f"PASS all fixture render scenarios; screenshots: {SHOTS}; real backend integration: NOT RUN")
        browser.close()


if __name__ == "__main__":
    main()
