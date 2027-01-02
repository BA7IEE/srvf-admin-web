#!/usr/bin/env python3
"""Real-browser regression for the participation monthly report at 900/1440.

ALL /api requests are intercepted with synthetic fixtures; no backend, real data,
or external network is used.  The same synthetic scene is captured at
1440x900 and 900x768.  Run in GitHub CI via the Activity browser workflow.
"""
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
from simple_activity_render_pass import BASE, Fixture

REPORT = "/api/admin/v1/meta/participation-overview"
ORG = "/api/admin/v1/organizations/options"
PATH = "/#/srvf/activities-domain/participation"
NAME = "合成演练队·跨区域山地水域应急救援联合保障中心" * 3
ORGS = [
    dict(
        id=f"fixture-team-{n}",
        label=NAME,
        code=f"T0{n}",
        parentId=None,
        nodeTypeCode="department",
    )
    for n in (1, 2)
]
PERMS = [
    "attendance.read.sheet",
    "activity-registration.read.record",
    "org.read.node",
]
DATES = {
    "dateFrom": ["2025-12-31T16:00:00.000Z"],
    "dateTo": ["2026-12-31T15:59:59.999Z"],
}


def months(offset):
    return [
        dict(
            month=f"2026-{n:02d}",
            activityCount=n + 2,
            completedActivityCount=n,
            participationCount=offset + n,
            totalServiceHours=f"{2 * (offset + n)}.50",
            averageAttendanceRate=0.875,
            noShowRate=0.125,
            durationHistogram=dict(
                under2Hours=n,
                from2To4Hours=offset - 3,
                from4To8Hours=2,
                atLeast8Hours=1,
            ),
        )
        for n in range(1, 13)
    ]


def fulfill(route, payload, status=200):
    route.fulfill(
        status=status,
        content_type="application/json",
        body=json.dumps(payload, ensure_ascii=False),
    )


def ok(route, data, status=200):
    fulfill(route, {"code": 0, "message": "ok", "data": data}, status)


class ReportFixture(Fixture):
    """Synthetic organization/report API with holdable late responses."""

    def __init__(self):
        super().__init__()
        self.permissions = list(PERMS)
        self.mode = "ok"
        self.held = None
        self.calls = []
        self.queries = []
        self.bad = []
        self.hold_org = False
        self.held_org = None

    def route(self, route):
        request = route.request
        url = urlsplit(request.url)
        if urlsplit(BASE).netloc != url.netloc:
            return route.abort("blockedbyclient")
        method = request.method
        path = url.path
        if path.startswith("/api/") and method != "GET" and not (
            path in ("/api/auth/v1/login", "/api/admin/v1/meta/resolve-labels")
            and method == "POST"
        ):
            self.bad.append([method, path])
            return route.abort("blockedbyclient")
        if path in (
            "/api/system/v1/authz/me/effective-permissions",
            "/api/system/v1/rbac/me/permissions",
        ):
            return ok(route, {"permissions": self.permissions})
        if path == "/api/admin/v1/meta/dashboard-summary":
            return ok(
                route,
                {"registrations": {"pending": 0, "waitlisted": 0}},
            )
        if path == "/api/system/v1/dict-options/activity_type":
            return ok(
                route,
                [dict(code="training", label="培训", status="ACTIVE", sortOrder=1)],
            )
        params = parse_qs(url.query)
        if path == "/api/admin/v1/meta/resolve-labels" and method == "POST":
            return ok(route, {})
        if path == ORG:
            self.queries.append(params)
            q = params.get("q", [""])[0]
            matches = [o for o in ORGS if q in o["label"] + o["code"]]
            items = matches[: int(params["limit"][0])]
            if self.hold_org:
                self.hold_org = False
                self.held_org = (route, items)
                return
            return ok(route, {"items": items})
        if path == REPORT:
            mode, self.mode = self.mode, "ok"
            self.calls.append({"query": params, "mode": mode})
            if mode == "hold":
                assert self.held is None
                self.held = route
                return
            if mode in ("denied", "failure"):
                status = 403 if mode == "denied" else 503
                return fulfill(
                    route,
                    {
                        "code": 30100 if status == 403 else 50300,
                        "message": "合成拒绝",
                    },
                    status=status,
                )
            offset = {
                None: 80,
                "fixture-team-1": 40,
                "fixture-team-2": 20,
            }[params.get("organizationId", [None])[0]]
            return ok(
                route,
                {"months": [] if mode == "empty" else months(offset)},
            )
        if path.startswith("/api/") and (
            "export" in path or "participation-summary" in path
        ):
            self.bad.append([method, path])
            return route.abort("blockedbyclient")
        return super().route(route)


def button(root, name):
    return root.get_by_role("button", name=name, exact=True)


def wait_until(predicate, page, attempts=100, pause=20):
    for _ in range(attempts):
        if predicate():
            return
        page.wait_for_timeout(pause)
    raise AssertionError("timed out waiting for fixture event")


def shot(page, output, width, name):
    page.evaluate("document.fonts.ready")
    path = output / f"participation-{width}-{name}.png"
    page.screenshot(path=str(path), animations="disabled")
    print("SHOT", path.name, flush=True)


def release_org(page, fixture):
    assert fixture.held_org is not None
    route, items = fixture.held_org
    fixture.held_org = None
    request = route.request
    with page.expect_event(
        "requestfinished", predicate=lambda req: req == request
    ):
        ok(route, {"items": items})
    page.evaluate(
        "() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))"
    )


def release_report(page, fixture, payload, status=200):
    assert fixture.held is not None
    route = fixture.held
    fixture.held = None
    request = route.request
    with page.expect_event(
        "requestfinished", predicate=lambda req: req == request
    ):
        fulfill(route, payload, status=status)
    page.evaluate(
        "() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))"
    )


def run(browser, width, height, restricted=False):
    context = browser.new_context(
        viewport={"width": width, "height": height},
        timezone_id="Asia/Shanghai",
        locale="zh-CN",
        service_workers="block",
        reduced_motion="reduce",
    )
    fixture = ReportFixture()
    if restricted:
        fixture.permissions.remove("attendance.read.sheet")
    context.route("**/*", fixture.route)
    page = context.new_page()
    page.set_default_timeout(25000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)[:500]))
    output = Path(os.environ["SCREEN_DIR"])
    output.mkdir(parents=True, exist_ok=True)
    try:
        page.clock.set_fixed_time(
            datetime(2026, 12, 18, 4, tzinfo=timezone.utc)
        )
        page.goto(BASE + "/#/login")
        page.get_by_placeholder("账号").fill("fixture")
        page.get_by_placeholder("密码").fill("Fixture123456")
        button(page, "登录").click()
        page.wait_for_url(lambda url: "/login" not in url)
        page.goto(BASE + PATH)
        root = page.locator(".monthly-report")
        if restricted:
            expect(
                root.get_by_text("当前账号暂无此操作权限，请联系管理员开通")
            ).to_be_visible()
            expect(root.locator("table, canvas")).to_have_count(0)
            assert not fixture.calls
            assert not fixture.queries
            shot(page, output, width, "10-no-access")
        else:
            expect(
                root.get_by_role("heading", level=1, name="参与月报")
            ).to_be_visible()
            rows = root.locator("tbody tr")
            expect(rows.first).to_contain_text("162.50")
            expect(root.locator(".monthly-chart canvas").first).to_be_attached()
            expect(
                root.get_by_role("heading", level=1, name="参与月报")
            ).to_be_in_viewport()
            assert root.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
            assert fixture.calls == [{"query": DATES, "mode": "ok"}], fixture.calls
            shot(page, output, width, "01-first-screen")

            scope = root.locator(".scope")
            results = root.locator(".results")
            picker = root.locator("summary")
            expect(scope).to_contain_text("全部可见组织")
            picker.click()
            text = root.get_by_placeholder("输入组织名称或编码")
            expect(text).to_be_focused()
            # Opening the picker loads the default organization list once.
            wait_until(lambda: len(fixture.queries) >= 1, page)
            page.wait_for_timeout(80)
            baseline_org_queries = len(fixture.queries)

            # Same-name organizations; normal Enter triggers one query and a
            # second Enter while that request is in flight triggers none.
            text.fill("合成演练")
            fixture.hold_org = True
            with page.expect_request(
                lambda req: urlsplit(req.url).path == ORG
            ):
                text.press("Enter")
            wait_until(lambda: fixture.held_org is not None, page)
            assert len(fixture.queries) == baseline_org_queries + 1, fixture.queries
            text.press("Enter")
            page.wait_for_timeout(120)
            assert len(fixture.queries) == baseline_org_queries + 1, fixture.queries
            release_org(page, fixture)
            choices = root.locator(".matches button")
            expect(choices).to_have_count(2)
            for i, item in enumerate(ORGS):
                expect(choices.nth(i)).to_have_text(
                    f"{NAME} · {item['code']} · 编号 {item['id']}"
                )
            assert fixture.queries[-1] == {
                "q": ["合成演练"],
                "status": ["ACTIVE"],
                "limit": ["100"],
            }
            shot(page, output, width, "02-same-name")

            choices.nth(1).press("Enter")
            expect(picker).to_be_focused()
            expect(picker).to_contain_text("fixture-team-2")
            expect(root.get_by_text("筛选已更改，查询后生效")).to_be_visible()
            expect(scope).to_contain_text("全部可见组织")
            expect(rows.first).to_contain_text("162.50")
            assert len(fixture.calls) == 1
            shot(page, output, width, "03-edited")

            button(root, "查询月报").click()
            expect(rows.first).to_contain_text("42.50")
            expect(scope).to_contain_text("fixture-team-2（含下级）")
            query = dict(
                DATES,
                organizationId=["fixture-team-2"],
                includeDescendants=["true"],
            )
            assert fixture.calls[-1]["query"] == query
            shot(page, output, width, "04-selected")

            button(root, "2026-01").click()
            for n in range(2, 13):
                page.keyboard.press("ArrowDown")
                target = button(root, f"2026-{n:02d}")
                expect(target).to_be_focused()
                expect(target).to_be_in_viewport()
                expect(root.locator("aside dd").first).to_have_text(str(n))
            page.keyboard.press("ArrowUp")
            expect(button(root, "2026-11")).to_be_focused()
            button(root, "下一条").click()
            expect(button(root, "2026-12")).to_be_focused()
            expect(button(root, "下一条")).to_be_disabled()
            assert len(fixture.calls) == 2
            assert root.locator(".records").evaluate("e => e.scrollTop > 0")
            shot(page, output, width, "05-months")

            with page.expect_response(
                lambda res: urlsplit(res.url).path == REPORT
            ):
                button(root, "刷新月报").click()
            expect(button(root, "2026-12")).to_have_attribute(
                "aria-pressed", "true"
            )
            assert button(root, "2026-12").evaluate(
                """e => {
                    const row = e.getBoundingClientRect();
                    const box = e.closest('.records').getBoundingClientRect();
                    return row.top >= box.top && row.bottom <= box.bottom + 1;
                }"""
            )

            # Old success late: held refresh (org2) is superseded by a new org1
            # query; releasing the old success must not replace the new result.
            fixture.mode = "hold"
            with page.expect_request(
                lambda req: urlsplit(req.url).path == REPORT
            ):
                button(root, "刷新月报").click()
            wait_until(lambda: fixture.held is not None, page)
            expect(rows).to_have_count(0)
            picker.click()
            choices.first.click()
            button(root, "查询月报").click()
            expect(rows.first).to_contain_text("82.50")
            assert fixture.calls[-1]["query"] == dict(
                query, organizationId=["fixture-team-1"]
            )
            release_report(page, fixture, {"code": 0, "message": "ok", "data": {"months": months(60)}})
            expect(rows.first).to_contain_text("82.50")
            expect(scope).to_contain_text("fixture-team-1")
            shot(page, output, width, "06-late-success")

            for mode, marker in [
                ("empty", root.get_by_text("当前条件下没有可见的活动，请调整筛选或核对可见范围")),
                ("failure", results.get_by_role("alert")),
            ]:
                fixture.mode = mode
                button(root, "刷新月报").click()
                expect(marker).to_be_visible()
                expect(rows).to_have_count(0)
                expect(root.locator("aside")).to_have_count(0)
                shot(page, output, width, "07-" + mode)
            button(results, "重试").click()
            expect(rows.first).to_contain_text("82.50")
            assert fixture.calls[-1]["query"] == fixture.calls[-2]["query"]
            shot(page, output, width, "08-retry")

            # Old 403/30100 late: held refresh (org1) superseded by org2 success;
            # releasing a 403/30100 must not clear the new result or permissions.
            fixture.mode = "hold"
            with page.expect_request(
                lambda req: urlsplit(req.url).path == REPORT
            ):
                button(root, "刷新月报").click()
            wait_until(lambda: fixture.held is not None, page)
            expect(rows).to_have_count(0)
            picker.click()
            choices.nth(1).click()
            button(root, "查询月报").click()
            expect(rows.first).to_contain_text("42.50")
            expect(scope).to_contain_text("fixture-team-2")
            release_report(
                page,
                fixture,
                {"code": 30100, "message": "合成拒绝"},
                status=403,
            )
            page.wait_for_timeout(120)
            expect(rows.first).to_contain_text("42.50")
            expect(scope).to_contain_text("fixture-team-2")
            expect(
                results.get_by_text("当前账号暂无此操作权限，请联系管理员开通")
            ).to_have_count(0)
            shot(page, output, width, "06-late-denied")

            fixture.mode = "denied"
            button(root, "刷新月报").click()
            expect(
                results.get_by_text("当前账号暂无此操作权限，请联系管理员开通")
            ).to_be_visible()
            expect(root.locator("tbody, aside, canvas")).to_have_count(0)
            shot(page, output, width, "09-denied")

        assert not fixture.bad, fixture.bad
        assert not errors, errors
        print(
            f"PASS participation {width}x{height} restricted={restricted}",
            flush=True,
        )
    except Exception:
        if not page.is_closed():
            try:
                shot(page, output, width, "first-failure")
            except Exception:
                pass
        raise
    finally:
        context.close()


if __name__ == "__main__":
    with sync_playwright() as engine:
        with engine.chromium.launch(channel="chromium") as browser:
            for width, height in [(1440, 900), (900, 768)]:
                run(browser, width, height)
                run(browser, width, height, restricted=True)
