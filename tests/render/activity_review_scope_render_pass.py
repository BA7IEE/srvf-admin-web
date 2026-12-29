"""The personal review queue must use per-request decisions, including later pages.
Only HTTP responses are synthetic. No review operation is submitted.
"""
import os
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from publish_review_render_pass import APPROVE, READ, RETURN, ReviewerFixture, review_fixture
from simple_activity_render_pass import BASE

QUEUE = "/api/admin/v1/activity-publish-reviews"
VERIFY = "authz.action-state.decision"


class ScopeFixture(ReviewerFixture):
    def __init__(self):
        super().__init__()
        self.permissions = [READ, APPROVE, RETURN, VERIFY]
        self.grants = [READ, APPROVE, RETURN]
        self.batches, self.details = [], []
        self.queue_reads = 0
        self.fail_second = False
        self.requests = []
        for i in range(102):
            row = review_fixture()
            row.update(id=f"review-list-{i:04d}", activityId=f"review-activity-{i:04d}",
                       activityTitle="未送审的改动")
            if i == 0:
                row["submittedByUserId"] = self.user
            for version in (row["snapshot"], row["snapshot"]["base"]):
                version["activity"]["title"] = f"队内训练申请 {i:04d}"
            self.requests.append(row)

    def route(self, route):
        req = route.request
        url = urlsplit(req.url)
        if url.netloc != urlsplit(BASE).netloc:
            return route.abort("blockedbyclient")
        path, q = url.path, parse_qs(url.query)

        def ok(data):
            route.fulfill(status=200, json={"code": 0, "message": "ok", "data": data})

        def page(rows):
            size, number = (int(q.get(k, [v])[0]) for k, v in (("pageSize", 20), ("page", 1)))
            return ok(dict(items=rows[(number - 1) * size:number * size], total=len(rows), page=number, pageSize=size))

        if path == "/api/admin/v1/me":
            return ok({"userId": self.user, "username": "fixture", "nickname": "模拟审核员",
                       "role": "ADMIN", "status": "ACTIVE", "memberId": self.member})
        if path == "/api/system/v1/rbac/me/permissions":
            return ok({"permissions": self.grants})
        if path == "/api/admin/v1/activities":
            return page([])
        if path == "/api/system/v1/dict-options/activity_type":
            return ok([])
        if path == QUEUE:
            self.queue_reads += 1
            assert req.method == "GET" and q["status"] == ["pending"]
            return page(self.requests)
        if path.startswith(QUEUE + "/"):
            self.details.append(path)
            return route.abort("failed")
        if path == "/api/admin/v1/authz/action-state/batch":
            items = req.post_data_json["items"]
            self.batches.append(items)
            assert req.method == "POST" and 1 <= len(items) <= 200
            assert all(x["resourceType"] == "activity_publish_review" and
                       x["action"] in (APPROVE, RETURN) and
                       x["resourceId"] != self.requests[0]["id"] for x in items)
            if self.fail_second and items[0]["resourceId"] == self.requests[100]["id"]:
                return route.abort("failed")
            # Only one of the two configured actions is allowed for one row on each page.
            return ok({"items": [dict(item, allowed=(
                item["action"] == RETURN and item["resourceId"] in ("review-list-0001", "review-list-0101")
            ), reason="matched") for item in items]})
        return super().route(route)


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("RP_CHROMIUM", "/usr/bin/chromium"), headless=True)
        ctx = browser.new_context(service_workers="block", viewport={"width": 1300, "height": 809})
        f = ScopeFixture()
        ctx.route("**/*", f.route)
        p = ctx.new_page()
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.set_default_timeout(12000)

        def click(name):
            p.get_by_role("button", name=name, exact=True).click()
            p.wait_for_load_state("networkidle")

        p.goto(BASE + "/#/login")
        p.get_by_placeholder("账号").fill("fixture")
        p.get_by_placeholder("密码").fill("Fixture123456")
        click("登录")
        p.wait_for_url(lambda url: "/login" not in url)
        p.get_by_role("link", name="活动列表", exact=True).click()
        workspace = p.get_by_test_id("activity-workspace")
        rows = workspace.locator("[data-activity-row]")
        all_requests = workspace.get_by_role("link", name="前往审批工作台", exact=True)
        click("待我处理")
        expect(workspace).to_contain_text("无法核实哪些申请")
        expect(rows).to_have_count(0)
        expect(all_requests).to_be_visible()
        expect(workspace.get_by_role("button", name="重新加载")).to_have_count(0)
        assert not f.batches and not f.details
        all_requests.focus()
        p.keyboard.press("Shift+Tab")
        p.keyboard.press("Tab")
        expect(all_requests).to_be_focused()
        assert all_requests.evaluate("""a => {
            const s = getComputedStyle(a);
            return s.outlineStyle !== "none" && s.color !== getComputedStyle(a.parentElement).color;
        }""")
        print("PASS global action codes without decision permission: no work claimed, read-only entry retained")

        click("正式活动")
        f.grants.append(VERIFY)
        f.fail_second = True
        p.evaluate("""() => {
          window.errorToasts = 0;
          new MutationObserver(() => {
            if (document.querySelector(".el-message--error")) window.errorToasts++;
          }).observe(document.body, {subtree:true, childList:true});
        }""")
        click("待我处理")
        expect(workspace.get_by_role("button", name="重新加载", exact=True)).to_be_enabled()
        expect(rows).to_have_count(0)
        expect(workspace).not_to_contain_text("队内训练申请")
        assert p.evaluate("window.errorToasts") == 0
        print("verified batch sizes", [len(items) for items in f.batches], flush=True)
        assert [len(items) for items in f.batches] == [198, 4]
        print("PASS second-page decision failure leaves no partial rows or false total")

        f.fail_second = False
        click("重新加载")
        expect(rows).to_have_count(2)
        expect(workspace.get_by_role("link", name="查看全部申请", exact=True)).to_be_visible()
        expect(rows.nth(0)).to_contain_text("队内训练申请 0001")
        expect(rows.nth(1)).to_contain_text("队内训练申请 0101")
        expect(workspace).not_to_contain_text("未送审的改动")
        assert [len(items) for items in f.batches] == [198, 4, 198, 4]
        assert not f.details and not f.posts
        print("PASS exactly two actionable snapshots, no self, no per-row detail, no review command")

        click("正式活动")
        # The menu still has the previous grant, but fresh effective permissions lost READ.
        count = f.queue_reads
        f.permissions = []
        click("待我处理")
        expect(workspace).to_contain_text("当前账号没有查看发布申请的权限")
        expect(rows).to_have_count(0)
        expect(all_requests).to_have_count(0)
        expect(workspace.get_by_role("link", name="查看全部申请")).to_have_count(0)
        expect(workspace.get_by_role("button", name="重新加载")).to_have_count(0)
        assert f.queue_reads == count and len(f.batches) == 4 and not f.details and not f.posts
        print("PASS lost READ: no retry, approval link, list read or action check")

        click("正式活动")
        f.permissions = [READ]
        click("待我处理")
        expect(workspace).to_contain_text("无法核实哪些申请")
        expect(rows).to_have_count(0)
        expect(all_requests).to_be_visible()
        assert len(f.batches) == 4 and not f.details
        all_requests.click()
        expect(p.get_by_role("heading", name="工作台待办列表")).to_be_visible()
        assert not errors and not f.unexpected and not f.posts, (errors, f.unexpected)
        print("PASS read-only user keeps independent approvals workbench access")
        browser.close()


if __name__ == "__main__":
    main()
