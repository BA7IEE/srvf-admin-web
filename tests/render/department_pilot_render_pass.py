"""Local-only admin pilot regression. Run with pnpm dev and the same RP_* as simple_activity_render_pass."""
import os
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from simple_activity_render_pass import BASE, ID, LIST, ORG, Fixture, field, snapshot


class Pilot(Fixture):
    def __init__(self):
        super().__init__()
        self.permissions = ["activity.create.record", "org.read.node", "org.update.node",
                            "member.read.record", "member.update.record"]
        self.options = []
        self.updates = []
        self.draft = snapshot({
            "title": "试运行培训", "location": "线上会议", "isOnline": True,
            "defaultPlaceVisibilityCode": "public", "startAt": "2030-04-12T01:00:00.000Z",
            "endAt": "2030-04-12T03:00:00.000Z",
        })
        self.draft["policies"] = [
            {"kind": kind, "mode": "inherit", "layerCode": "activity", "version": None}
            for kind in ["time", "contribution"]
        ]

    def route(self, route):
        request = route.request
        url = urlsplit(request.url)
        if url.netloc != urlsplit(BASE).netloc:
            return route.abort()
        path = url.path

        def ok(data):
            return route.fulfill(json={"code": 0, "message": "ok", "data": data})

        if request.method == "GET":
            if path.startswith("/api/system/v1/dict-options/"):
                kind = path.rsplit("/", 1)[1]
                self.options.append(kind)
                if kind == "member_grade":
                    return ok([
                        {"code": "old", "label": "历史等级", "status": "INACTIVE", "sortOrder": 1},
                        {"code": "regular", "label": "现用等级", "status": "ACTIVE", "sortOrder": 2},
                    ])
                return ok([
                    {"code": "old", "label": "原保障组", "status": "INACTIVE", "sortOrder": 1},
                    {"code": "dept", "label": "现用部门", "status": "ACTIVE", "sortOrder": 2},
                ] if kind == "node_type" else [])
            if path == "/api/admin/v1/organizations/tree":
                return ok([{"id": ORG, "name": "试运行组织", "nodeTypeCode": "old", "sortOrder": 1,
                            "code": "TEST", "parentId": None, "status": "ACTIVE", "children": []}])
            if path == "/api/admin/v1/organizations/tree-with-summary":
                return ok([])
            if path == "/api/admin/v1/members":
                return ok({"items": [{"id": "member-test", "memberNo": "TEST001", "realName": "测试队员",
                                      "gradeCode": "old", "status": "ACTIVE", "hasAccount": False}],
                           "page": 1, "pageSize": 10, "total": 1})
            if path == f"/api/app/v1/my/managed-activities/{ID}" and not self.get_fail:
                return ok({"activity": {**self.draft, "id": ID}, "initiator": {"id": "member-fixture-0001"},
                           "counts": {"sessions": 1}, "draftCreationMode": "template",
                           "publishReview": {"status": (self.draft["review"] or {}).get("status")}})
        if path == f"/api/admin/v1/organizations/{ORG}" and request.method == "PATCH":
            self.updates.append(request.post_data_json)
            return ok({})
        return super().route(route)


def main():
    assert urlsplit(BASE).hostname in {"localhost", "127.0.0.1"}
    fixture = Pilot()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("RP_CHROMIUM"), headless=True)
        context = browser.new_context(timezone_id="Asia/Shanghai", service_workers="block")
        context.route("**/*", fixture.route)
        page = context.new_page()
        page.set_default_timeout(12000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        expect.set_options(timeout=10000)
        page.goto(BASE + "/#/login", wait_until="networkidle")
        page.get_by_placeholder("账号").fill("fixture")
        page.get_by_placeholder("密码").fill("Fixture123456")
        page.get_by_role("button", name="登录", exact=True).click()
        page.wait_for_url(lambda u: "/login" not in u)
        expect(page.get_by_role("heading", name="开始工作")).to_be_visible()
        page.get_by_role("link", name="活动列表", exact=True).click()
        expect(page.get_by_test_id("simple-entry")).to_be_visible()
        page.wait_for_load_state("networkidle")
        page.goto(BASE + "/#/srvf/base-data/organizations")
        expect(page.get_by_text("试运行组织", exact=True).first).to_be_visible()
        expect(page.get_by_text("原保障组", exact=True).first).to_be_visible()
        page.get_by_role("button", name="编辑", exact=True).first.click()
        dialog = page.get_by_role("dialog", name="编辑组织节点")
        select = dialog.locator(".el-select")
        expect(select).to_contain_text("原保障组")
        select.click()
        expect(page.get_by_role("option", name="原保障组")).to_have_attribute("aria-disabled", "true")
        expect(page.get_by_role("option", name="现用部门")).to_be_enabled()
        select.click()
        with page.expect_response(lambda r: r.request.method == "PATCH" and r.url.endswith("/" + ORG)):
            dialog.get_by_role("button", name="确定", exact=True).click()
        expect(dialog).not_to_be_visible()
        assert len(fixture.updates) == 1 and "nodeTypeCode" not in fixture.updates[0], fixture.updates
        assert fixture.options.count("node_type") == 1 and "activity_type" in fixture.options, fixture.options
        print("PASS login-only options, inactive labels and unchanged historical node type")

        page.goto(BASE + "/#/srvf/members-domain/members")
        member = page.locator(".el-table tbody tr").filter(has_text="测试队员")
        expect(member).to_contain_text("历史等级")
        grade = page.get_by_role("combobox", name="队员等级")
        page.locator(".el-select").filter(has=grade).click()
        expect(page.get_by_role("option", name="现用等级")).to_be_visible()
        expect(page.get_by_role("option", name="历史等级")).to_have_count(0)
        grade.press("Escape")
        member.locator(".member-menu button").click()
        page.get_by_text("编辑队员资料", exact=True).click()
        member_dialog = page.get_by_role("dialog", name="编辑队员")
        expect(member_dialog.locator(".el-select")).to_contain_text("历史等级")
        member_dialog.locator(".el-select").click()
        expect(page.get_by_role("option", name="历史等级")).to_have_attribute("aria-disabled", "true")
        member_dialog.get_by_role("button", name="取消", exact=True).click()
        expect(member_dialog).not_to_be_visible()
        assert fixture.options.count("member_grade") == 1
        assert not any(path.startswith(("/api/system/v1/dict-types", "/api/system/v1/dict-items"))
                       for _, path in fixture.reads)
        print("PASS member filter excludes inactive grades, edit shows the disabled original")

        url = BASE + "/#" + LIST + "/" + ID + "/simple-draft?edit=1"
        page.goto(url)
        draft = page.get_by_test_id("simple-draft")
        save = draft.get_by_role("button", name="保存草稿", exact=True)
        edit = draft.get_by_role("button", name="编辑活动", exact=True)
        expect(save).to_be_enabled()
        field(page, "活动标题").fill("本人保存模板草稿")
        save.click()
        expect(draft.get_by_text("草稿已保存，请核对下方场次和下一步。", exact=True)).to_be_visible()
        assert len(fixture.saves) == 1 and fixture.saves[0]["organizationId"] == ORG
        assert fixture.saves[0]["title"] == "本人保存模板草稿"
        expect(edit).to_be_enabled()
        for name in ["调整组织和类型", "添加场次和岗位"]:
            expect(draft.get_by_role("button", name=name, exact=True)).to_have_count(0)
        print("PASS create-only template save with version check, no department controls")

        fixture.save_mode = "denied"
        edit.click()
        field(page, "活动标题").fill("保留被拒绝的输入")
        save.click()
        expect(draft).to_contain_text("接手他人的草稿需要修改权限，本次输入已保留")
        expect(save).to_be_disabled()
        expect(field(page, "活动标题")).to_have_value("保留被拒绝的输入")
        fixture.org_mode = "empty"
        draft.get_by_role("button", name="取消编辑并重新读取").click()
        page.get_by_role("button", name="放弃本次编辑", exact=True).click()
        refresh = draft.get_by_role("button", name="刷新状态", exact=True)
        expect(refresh).to_be_enabled()
        expect(edit).to_have_count(0)
        expect(save).to_have_count(0)
        fixture.org_mode = "denied"
        refresh.click()
        expect(draft).to_contain_text("暂时无法核对可发起的组织")
        expect(edit).to_have_count(0)
        fixture.org_mode = "ok"
        refresh.click()
        expect(edit).to_be_enabled()
        fixture.draft["review"] = {"id": "review-test", "status": "pending", "requestType": "initial"}
        fixture.draft["editable"] = False
        page.reload(wait_until="networkidle")
        expect(draft).to_contain_text("已提交审核")
        expect(save).to_have_count(0)
        expect(edit).to_have_count(0)
        fixture.get_fail = True
        page.reload(wait_until="networkidle")
        expect(draft.get_by_role("button", name="重新加载草稿")).to_be_visible()
        expect(save).to_have_count(0)
        expect(edit).to_have_count(0)
        assert len(fixture.saves) == 2
        assert not errors and not fixture.unexpected, (errors, fixture.unexpected)
        print("PASS 403 retains input, scope retry, pending and inaccessible drafts")
        browser.close()


if __name__ == "__main__":
    main()
