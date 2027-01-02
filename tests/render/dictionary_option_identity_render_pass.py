#!/usr/bin/env python3
"""Real-browser regression for item 63 dictionary option identity at 900/1440.

ALL /api requests are intercepted with synthetic fixtures; no backend or real data.
Pre-fix counterexamples kept as assertions:
- a late A tree response must not replace B after switching categories;
- a B read failure must leave no old A row or action available;
- edit/status writes must target B only (b1), and cancel sends no write.
Run in CI: Activity browser workflow, or locally against dev server with:
  RP_BASE=http://127.0.0.1:8848 SCREEN_DIR=/tmp/srvf-dictionary-render \
    uv run --offline --with playwright python tests/render/dictionary_option_identity_render_pass.py
"""
import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
from simple_activity_render_pass import BASE, Fixture

DICT_PERMISSIONS = [
    "dict.read.type",
    "dict.read.item",
    "dict.create.type",
    "dict.update.type",
    "dict.delete.type",
    "dict.create.item",
    "dict.update.item",
    "dict.delete.item",
]
NOW = "2027-01-02T00:00:00.000Z"
TYPE_A = "type-a"
TYPE_B = "type-b"


def make_type(type_id, code, label):
    return {
        "id": type_id,
        "code": code,
        "label": label,
        "status": "ACTIVE",
        "sortOrder": 0,
        "createdAt": NOW,
        "updatedAt": NOW,
    }


def make_item(type_id, item_id, label="培训", status="ACTIVE"):
    return {
        "id": item_id,
        "typeId": type_id,
        "code": "same",
        "label": label,
        "parentId": None,
        "sortOrder": 1,
        "status": status,
        "createdAt": NOW,
        "updatedAt": NOW,
        "children": [],
    }


class DictionaryFixture(Fixture):
    """Synthetic dictionary API with optional held tree response and one-shot failure."""

    def __init__(self):
        super().__init__()
        self.permissions = list(DICT_PERMISSIONS)
        self.types = [
            make_type(TYPE_A, "activity_a", "活动分类 a"),
            make_type(TYPE_B, "activity_b", "活动分类 b"),
        ]
        self.items = {
            TYPE_A: [make_item(TYPE_A, "a1")],
            TYPE_B: [make_item(TYPE_B, "b1")],
        }
        self.writes = []
        self.tree_reads = []
        self.hold_tree = None
        self.held_tree = None
        self.fail_tree = set()

    @staticmethod
    def ok(route, data, status=200):
        return route.fulfill(
            status=status,
            content_type="application/json",
            body=json.dumps({"code": 0, "message": "ok", "data": data}),
        )

    def tree(self, type_id):
        return json.loads(json.dumps(self.items[type_id]))

    def route(self, route):
        request = route.request
        url = urlsplit(request.url)
        if url.netloc != urlsplit(BASE).netloc:
            return route.abort("blockedbyclient")
        method = request.method
        path = url.path
        if path == "/api/system/v1/rbac/me/permissions":
            assert method == "GET"
            return self.ok(route, {"permissions": self.permissions})
        if path == "/api/system/v1/dict-types":
            assert method == "GET"
            query = parse_qs(url.query)
            page = int(query.get("page", [1])[0])
            size = int(query.get("pageSize", [100])[0])
            return self.ok(
                route,
                {
                    "items": json.loads(json.dumps(self.types)),
                    "total": len(self.types),
                    "page": page,
                    "pageSize": size,
                },
            )
        if path == "/api/system/v1/dict-items/tree":
            assert method == "GET"
            query = parse_qs(url.query)
            type_id = query.get("typeId", [""])[0]
            self.tree_reads.append(type_id)
            if type_id in self.fail_tree:
                self.fail_tree.remove(type_id)
                return route.fulfill(
                    status=400,
                    content_type="application/json",
                    body=json.dumps(
                        {"code": 99999, "message": "读取选项失败", "data": None}
                    ),
                )
            if self.hold_tree == type_id:
                self.hold_tree = None
                self.held_tree = (type_id, route)
                return
            return self.ok(route, self.tree(type_id))
        if path.startswith("/api/system/v1/dict-items/") and method == "PATCH":
            body = request.post_data_json or {}
            status_route = path.endswith("/status")
            item_id = path.split("/")[-2] if status_route else path.rsplit("/", 1)[-1]
            self.writes.append((method, path, dict(body)))
            found = None
            for rows in self.items.values():
                for row in rows:
                    if row["id"] == item_id:
                        found = row
            assert found is not None, path
            if status_route:
                found["status"] = body["status"]
            else:
                found["label"] = body["label"]
                found["sortOrder"] = body["sortOrder"]
            return self.ok(
                route, {key: value for key, value in found.items() if key != "children"}
            )
        return super().route(route)


def shot(page, output, name):
    page.screenshot(
        path=str(output / f"{name}.png"), animations="disabled", full_page=True
    )


def wait_until(predicate, page, attempts=100, pause=20):
    for _ in range(attempts):
        if predicate():
            return
        page.wait_for_timeout(pause)
    raise AssertionError("timed out waiting for fixture event")


def check_width(browser, width, height):
    context = browser.new_context(
        viewport={"width": width, "height": height},
        timezone_id="Asia/Shanghai",
        locale="zh-CN",
        service_workers="block",
        reduced_motion="reduce",
    )
    fixture = DictionaryFixture()
    context.route("**/*", fixture.route)
    page = context.new_page()
    page.set_default_timeout(30000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    output = Path(os.environ["SCREEN_DIR"])
    output.mkdir(parents=True, exist_ok=True)
    try:
        page.goto(BASE + "/#/login")
        page.get_by_placeholder("账号").fill("fixture")
        page.get_by_placeholder("密码").fill("Fixture123456")
        page.get_by_role("button", name="登录", exact=True).click()
        page.wait_for_url(lambda url: "/login" not in url)
        page.goto(BASE + "/#/srvf/base-data/dictionaries")
        expect(page.get_by_role("heading", name="选项管理", exact=True)).to_be_visible()

        nav = page.locator('nav[aria-label="选项分类"]')
        section = page.locator('section[aria-label="当前分类"]')
        a_btn = nav.locator("button").filter(has_text="activity_a")
        b_btn = nav.locator("button").filter(has_text="activity_b")
        expect(a_btn).to_have_count(1)
        expect(b_btn).to_have_count(1)

        # Load A first; its row is deliberately identical in code/label to B's row.
        a_btn.click()
        expect(a_btn).to_have_attribute("aria-pressed", "true")
        expect(section.get_by_role("button", name="编辑 培训 same", exact=True)).to_be_visible()
        expect(section.get_by_role("button", name="停用 培训 same", exact=True)).to_be_visible()
        shot(page, output, f"dictionary-{width}-01-a-loaded")

        # Pre-fix counterexample 1: hold A refresh, switch to B, release late A.
        fixture.hold_tree = TYPE_A
        with page.expect_request(
            lambda req: "/api/system/v1/dict-items/tree" in req.url
            and "typeId=type-a" in req.url
        ):
            section.get_by_role("button", name="刷新选项", exact=True).click()
        wait_until(lambda: fixture.held_tree is not None, page)
        b_btn.click()
        expect(b_btn).to_have_attribute("aria-pressed", "true")
        expect(section.get_by_role("button", name="编辑 培训 same", exact=True)).to_be_visible()
        held_type, held_route = fixture.held_tree
        fixture.held_tree = None
        with page.expect_response(
            lambda res: "/api/system/v1/dict-items/tree" in res.url
            and "typeId=type-a" in res.url
        ):
            held_route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {"code": 0, "message": "ok", "data": fixture.tree(held_type)}
                ),
            )
        page.wait_for_timeout(150)
        expect(section.locator(".el-table__body tr")).to_have_count(1)
        expect(section.locator(".el-table__body tr").first).to_contain_text("培训")
        expect(section.locator(".el-table__body tr").first).to_contain_text("same")
        expect(b_btn).to_have_attribute("aria-pressed", "true")
        expect(a_btn).to_have_attribute("aria-pressed", "false")
        shot(page, output, f"dictionary-{width}-02-late-a-ignored")

        # Cancel an edit: no request and no row change.
        section.get_by_role("button", name="编辑 培训 same", exact=True).click()
        dlg = page.locator(".el-dialog:visible")
        expect(dlg).to_be_visible()
        dlg.get_by_placeholder("请输入显示名").fill("不应保存")
        dlg.get_by_role("button", name="取消", exact=True).click()
        expect(page.locator(".el-dialog:visible")).to_have_count(0)
        assert fixture.writes == []
        expect(section.get_by_role("button", name="编辑 培训 same", exact=True)).to_be_visible()

        # Edit B after A's late response: review first, then write only b1.
        section.get_by_role("button", name="编辑 培训 same", exact=True).click()
        dlg = page.locator(".el-dialog:visible")
        expect(dlg).to_contain_text("所属分类 · 活动分类 b（activity_b） · 启用")
        dlg.get_by_placeholder("请输入显示名").fill("实训")
        dlg.get_by_role("button", name="核对内容", exact=True).click()
        expect(dlg).to_contain_text("提交后")
        expect(dlg).to_contain_text("实训（same）")
        shot(page, output, f"dictionary-{width}-03-edit-review")
        dlg.get_by_role("button", name="确认编辑", exact=True).click()
        expect(section.locator(".el-alert")).to_contain_text("编辑成功，已核对")
        expect(page.locator(".el-dialog:visible")).to_have_count(0)
        expect(section.get_by_role("button", name="编辑 实训 same", exact=True)).to_be_visible()
        assert fixture.writes == [
            ("PATCH", "/api/system/v1/dict-items/b1", {"label": "实训", "sortOrder": 1})
        ], fixture.writes
        assert fixture.items[TYPE_A][0]["label"] == "培训"
        shot(page, output, f"dictionary-{width}-04-edit-saved")

        # Pre-fix counterexample 2: switch A -> B while B read fails; old A row/actions vanish.
        a_btn.click()
        expect(a_btn).to_have_attribute("aria-pressed", "true")
        expect(section.get_by_role("button", name="编辑 培训 same", exact=True)).to_be_visible()
        fixture.fail_tree.add(TYPE_B)
        b_btn.click()
        expect(b_btn).to_have_attribute("aria-pressed", "true")
        expect(section.get_by_role("alert")).to_contain_text("读取选项失败")
        expect(section.locator(".el-table__body tr")).to_have_count(0)
        expect(section.get_by_role("button", name="编辑 培训 same", exact=True)).to_have_count(0)
        expect(section.get_by_role("button", name="停用 培训 same", exact=True)).to_have_count(0)
        assert len(fixture.writes) == 1
        shot(page, output, f"dictionary-{width}-05-read-failure-empty")

        # Retry only B; then stop cancel sends nothing, stop/enable write b1.
        section.get_by_role("button", name="重新读取选项", exact=True).click()
        expect(section.get_by_role("button", name="编辑 实训 same", exact=True)).to_be_visible()
        expect(section.locator(".el-table__body tr")).to_have_count(1)
        expect(b_btn).to_have_attribute("aria-pressed", "true")
        shot(page, output, f"dictionary-{width}-06-retry-b")

        section.get_by_role("button", name="停用 实训 same", exact=True).click()
        dlg = page.locator(".el-dialog:visible")
        expect(dlg).to_contain_text("确定停用这个选项吗？")
        dlg.get_by_role("button", name="取消", exact=True).click()
        expect(page.locator(".el-dialog:visible")).to_have_count(0)
        assert len(fixture.writes) == 1
        expect(section.get_by_role("button", name="停用 实训 same", exact=True)).to_be_visible()
        shot(page, output, f"dictionary-{width}-06b-stop-cancel")

        section.get_by_role("button", name="停用 实训 same", exact=True).click()
        dlg = page.locator(".el-dialog:visible")
        dlg.get_by_role("button", name="确认停用", exact=True).click()
        expect(section.locator(".el-alert")).to_contain_text("停用成功，已核对")
        expect(page.locator(".el-dialog:visible")).to_have_count(0)
        expect(section.get_by_role("button", name="启用 实训 same", exact=True)).to_be_visible()
        assert fixture.writes[-1] == (
            "PATCH",
            "/api/system/v1/dict-items/b1/status",
            {"status": "INACTIVE"},
        )
        assert fixture.items[TYPE_A][0]["status"] == "ACTIVE"
        shot(page, output, f"dictionary-{width}-07-stopped")

        section.get_by_role("button", name="启用 实训 same", exact=True).click()
        dlg = page.locator(".el-dialog:visible")
        dlg.get_by_role("button", name="确认启用", exact=True).click()
        expect(section.locator(".el-alert")).to_contain_text("启用成功，已核对")
        expect(page.locator(".el-dialog:visible")).to_have_count(0)
        expect(section.get_by_role("button", name="停用 实训 same", exact=True)).to_be_visible()
        assert fixture.writes == [
            ("PATCH", "/api/system/v1/dict-items/b1", {"label": "实训", "sortOrder": 1}),
            (
                "PATCH",
                "/api/system/v1/dict-items/b1/status",
                {"status": "INACTIVE"},
            ),
            (
                "PATCH",
                "/api/system/v1/dict-items/b1/status",
                {"status": "ACTIVE"},
            ),
        ], fixture.writes
        assert fixture.items[TYPE_A][0]["label"] == "培训"
        assert fixture.items[TYPE_A][0]["status"] == "ACTIVE"
        assert fixture.items[TYPE_A][0]["sortOrder"] == 1
        shot(page, output, f"dictionary-{width}-08-enabled")

        a_btn.click()
        expect(a_btn).to_have_attribute("aria-pressed", "true")
        expect(section.get_by_role("button", name="编辑 培训 same", exact=True)).to_be_visible()
        expect(section.get_by_role("button", name="停用 培训 same", exact=True)).to_be_visible()
        shot(page, output, f"dictionary-{width}-09-a-unchanged")

        assert not fixture.unexpected, fixture.unexpected
        assert not errors, [(error or "")[:1200] for error in errors]
        print(
            f"PASS dictionary {width}x{height}: late A ignored, failure cleared old A, "
            "edit/stop/enable wrote b1 only, cancel wrote none, screenshots saved"
        )
    finally:
        context.close()


if __name__ == "__main__":
    with sync_playwright() as engine:
        browser = engine.chromium.launch(channel="chromium")
        try:
            for width, height in ((900, 900), (1440, 900)):
                check_width(browser, width, height)
        finally:
            browser.close()
