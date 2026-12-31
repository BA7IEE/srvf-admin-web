#!/usr/bin/env python3
"""Only synthetic traffic. Open the real workbench with no approval or management grant."""
import os
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from simple_activity_render_pass import BASE, LIST, Fixture

MINE = "/api/admin/v1/my/activity-publish-reviews"


def application(number, version=1, change=False):
    return {
        "id": f"review-sample-{number}-{version}",
        "activityId": f"activity-sample-{number}",
        "requestType": "change" if change else "initial",
        "requestVersion": version,
        "submittedAt": f"2026-12-30T04:{59 - number:02d}:12Z",
        "title": "梧桐山夜巡备勤" if change else "周末绳索训练",
    }


class Submitted(Fixture):
    def __init__(self):
        super().__init__()
        self.permissions = []
        self.pending = [application(1), application(2, 3, True)]
        self.pages = []
        self.comparisons = []
        self.posts = []
        self.effects = []
        self.mode = None

    def route(self, route):
        req = route.request
        url = urlsplit(req.url)
        if url.netloc != urlsplit(BASE).netloc or not url.path.startswith(MINE + "/"):
            return super().route(route)
        if req.method == "GET":
            assert url.path == MINE + "/pending"
            params = parse_qs(url.query, keep_blank_values=True)
            page = int(params["page"][0])
            size = int(params["pageSize"][0])
            assert size in (20, 100)
            assert params == {"page": [str(page)], "pageSize": [str(size)]}
            if size == 20:
                self.pages.append(page)
            else:
                self.comparisons.append(page)
            if self.mode == "lost" and len(self.posts) == 2 and len(self.pages) == 3:
                return route.fulfill(json={"code": 40100})
            if self.mode == "offline-list":
                return route.fulfill(status=503, json={"code": 50300})
            data = dict(items=self.pending[(page-1)*size:page*size], total=len(self.pending),
                        page=page, pageSize=size)
            return route.fulfill(json={"code": 0, "data": data})
        assert req.method == "POST" and not url.query
        self.posts.append((url.path, req.post_data_json))
        if self.mode == "lost":
            return route.abort("connectionreset")
        if self.mode == "wrong-code":
            return route.fulfill(status=401, json={"code": 99999})
        if self.mode == "wrong-status":
            return route.fulfill(json={"code": 40100})
        if self.mode == "expired":
            return route.fulfill(status=401, json={"code": 40100})
        if self.mode == "moved":
            self.pending.pop(0)
            return route.abort("connectionreset")
        row = next((r for r in self.pending if self.posts[-1] == target(r)), None)
        if row is None:
            return route.fulfill(status=409, json={"code": 20033})
        receipt = {k: row[k] for k in ("id", "activityId", "requestType", "requestVersion")}
        self.effects.append(row)
        self.pending.remove(row)
        if self.mode == "wrong":
            receipt["requestVersion"] += 1
        return route.fulfill(json={"code": 0, "data": dict(receipt, status="withdrawn")})


def target(row):
    return MINE + "/" + row["id"] + "/withdraw", {"activityId": row["activityId"]}


def button(root, name):
    return root.get_by_role("button", name=name, exact=True)


def enter(page):
    page.goto(BASE + "/#/login")
    page.get_by_placeholder("账号").fill("fixture")
    page.get_by_placeholder("密码").fill("Fixture123456")
    button(page, "登录").click()
    page.get_by_role("link", name="活动列表", exact=True).click()
    page.wait_for_url("**" + LIST)
    button(page, "已送审").click()


def exercise(page, fixture):
    enter(page)
    panel = page.get_by_test_id("submitted-requests")
    rows = page.get_by_test_id("submitted-row")
    dialog = page.get_by_role("dialog", name="核对送审申请")
    result = panel.locator(".submitted-result")
    back = button(dialog, "返回列表")
    confirm = button(dialog, "确认撤回")
    expect(rows).to_have_count(2)
    expect(rows.first).to_contain_text("发布申请 · 第 1 版")
    expect(rows.first).to_contain_text("2026-12-30 12:58:12")
    expect(rows.last).to_contain_text("变更申请 · 第 3 版")
    expect(button(page, "待我处理")).to_have_count(0)
    expect(page.locator("#activity-search")).to_have_count(0)
    expect(panel).not_to_contain_text("review-sample")
    expect(panel).not_to_contain_text("activity-sample")

    # The second tap and the next keyboard activation must never confirm the dialog.
    page.set_viewport_size({"width": 390, "height": 844})
    link = button(rows.first, "查看")
    expect(rows.first.locator("time")).to_contain_text("提交于")
    for edge in ("top", "middle", "bottom"):
        link.click(trial=True)
        # The sidebar animates after crossing the mobile breakpoint. A trial
        # click checks only the centre and can precede the final row reflow.
        page.evaluate("document.fonts.ready")
        link.evaluate("""async el => {
            const ancestors = [];
            for (let node = el; node; node = node.parentElement) ancestors.push(node);
            const transitions = ancestors.flatMap(node => node.getAnimations())
                .filter(a => a instanceof CSSTransition && a.playState === 'running');
            await Promise.allSettled(transitions.map(a => a.finished));
        }""")
        link.click(trial=True)
        box = link.bounding_box()
        x = box["x"] + box["width"]/2
        y = box["y"] + {"top": 1, "middle": box["height"]/2, "bottom": box["height"] - 1}[edge]
        print("touch", edge, x, y, flush=True)
        assert 0 < x < 390 and 0 < y < 844
        hit = link.evaluate("""(el, [x, y]) => {
            const target = document.elementFromPoint(x, y);
            return el.contains(target) ? "button" : target?.tagName + "." + target?.className;
        }""", [x, y])
        assert hit == "button", (edge, box, hit)
        page.touchscreen.tap(x, y)
        page.touchscreen.tap(x, y)
        expect(back).to_be_focused()
        page.keyboard.press("Enter")
        expect(link).to_be_focused()
        assert not fixture.posts

    # Another client returned R1 and the same activity now has R2. Never substitute R2.
    first, changed = fixture.pending
    link.press("Space")
    expect(back).to_be_focused()
    fixture.pending[0] = application(1, 2)
    confirm.click()
    expect(result).to_contain_text("未能撤回")
    expect(result).to_be_focused()
    expect(rows.first).to_contain_text("发布申请 · 第 2 版")
    assert fixture.posts == [target(first)] and not fixture.effects

    # A 401 must not cause an automatic second withdrawal. A fresh confirmation can.
    fixture.mode = "expired"
    button(rows.last, "查看").click()
    expect(dialog).to_contain_text("已发布的活动保持不变")
    confirm.click()
    expect(result).to_contain_text("登录状态已失效")
    expect(result).to_contain_text("未自动重发")
    assert fixture.posts == [target(first), target(changed)] and not fixture.effects
    fixture.mode = None
    button(rows.last, "查看").click()
    expect(back).to_be_focused()
    page.keyboard.press("Tab")
    expect(confirm).to_be_focused()
    page.keyboard.press("Enter")
    expect(result).to_contain_text("已撤回第 3 版变更申请")
    expect(result).to_contain_text("已发布的活动保持不变")
    expect(result).to_be_focused()
    assert fixture.posts == [target(first), target(changed), target(changed)]
    assert fixture.effects == [changed]

    # A missing row and a successful HTTP response with a different version prove nothing.
    fixture.mode = "wrong"
    second = fixture.pending[0]
    link.press("Enter")
    confirm.click()
    expect(result).to_contain_text("撤回结果待核对")
    expect(result).not_to_contain_text("已撤回第")
    expect(rows).to_have_count(0)
    assert fixture.posts[-1] == target(second)
    page.reload()
    expect(result).to_contain_text("撤回结果待核对")
    assert len(fixture.posts) == 4
    assert len(fixture.effects) == 2

    fixture.pending = [application(i) for i in range(3, 44)]
    # Both candidates are below the fold when the selected request moves to page one.
    fixture.pending[19].update(title="滨江训练 · 一组", submittedAt="2026-12-30T04:36:13Z")
    fixture.pending[20].update(title="滨江训练 · 二组", submittedAt="2026-12-30T04:36:12Z")
    fixture.mode = "moved"
    old = len(fixture.pages)
    button(panel, "刷新已送审").click()
    expect(panel).to_contain_text("41 份审核中")
    panel.locator(".el-pagination .btn-next").click()
    expect(panel.locator(".el-pager .is-active")).to_have_text("2")
    expect(rows).to_have_count(20)
    selected = fixture.pending[20]
    link.click()
    confirm.click()
    expect(dialog).to_have_count(0)
    expect(result).to_be_focused()
    expect(result).to_contain_text("本页没找到")
    expect(result).not_to_contain_text("已撤回第")
    assert fixture.pages[old:] == [1, 2, 2], fixture.pages[old:]
    assert fixture.comparisons == [1]
    assert fixture.posts[-1] == target(selected)
    shortcut = button(result, "查看原申请")
    expect(shortcut).to_have_count(0)
    expect(result).not_to_contain_text(selected["title"])
    panel.locator(".el-pagination .btn-prev").click()
    expect(panel.locator(".el-pager .is-active")).to_have_text("1")
    expect(result).to_contain_text("这份申请仍在审核")
    assert fixture.pages[old:] == [1, 2, 2, 1], fixture.pages[old:]
    assert fixture.pending[19] == selected
    expect(result).to_contain_text(selected["title"])
    expect(result).not_to_contain_text("滨江训练 · 一组")
    expect(shortcut).to_be_in_viewport()
    expect(rows.last).not_to_be_in_viewport()
    shortcut.press("Enter")
    expect(back).to_be_focused()
    expect(dialog).to_contain_text(selected["title"])
    expect(dialog).not_to_contain_text("滨江训练 · 一组")
    expect(confirm).to_be_enabled()
    page.keyboard.press("Escape")
    expect(shortcut).to_be_focused()
    assert fixture.pages[old:] == [1, 2, 2, 1] and len(fixture.posts) == 5
    assert fixture.comparisons == [1, 1]

    # Rebinding after opening the dialog removes both title and action without any post.
    button(rows.last, "查看").click()
    expect(back).to_be_focused()
    expect(confirm).to_be_enabled()
    fixture.member = "another-member-fixture"
    confirm.click()
    expect(dialog).to_have_count(0)
    expect(panel).to_contain_text("登录身份已改变")
    expect(panel).not_to_contain_text(selected["title"])
    expect(shortcut).to_have_count(0)
    assert len(fixture.posts) == 5 and len(fixture.effects) == 2
    assert fixture.comparisons == [1, 1, 1]
    assert not fixture.unexpected
    assert not any(path.endswith("/withdraw") for _, path in fixture.reads)


def verify_receipt(page, fixture):
    enter(page)
    page.set_viewport_size({"width": 390, "height": 844})
    panel = page.get_by_test_id("submitted-requests")
    rows = page.get_by_test_id("submitted-row")
    dialog = page.get_by_role("dialog", name="核对送审申请")
    result = panel.locator(".submitted-result")
    expect(rows).to_have_count(2)
    change = fixture.pending[1]
    fixture.mode = "offline-list"
    button(rows.last, "查看").click()
    button(dialog, "确认撤回").click()
    expect(panel.get_by_role("alert")).to_be_focused()
    expect(panel).to_contain_text("已收到撤回回执")
    expect(panel).not_to_contain_text(change["title"])
    fixture.pending.append(change)
    fixture.mode = None
    button(panel, "重新读取").click()
    expect(result).to_contain_text("已收到撤回回执，清单仍显示审核中")
    expect(result).not_to_contain_text("已撤回第")
    expect(button(result, "查看原申请")).to_have_count(0)
    page.reload()
    expect(result).to_contain_text("已收到撤回回执")
    button(rows.last, "查看").click()
    expect(button(dialog, "返回列表")).to_be_focused()
    expect(button(dialog, "确认撤回")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(button(rows.last, "查看")).to_be_focused()
    fixture.pending[1] = application(2, 4, True)
    button(panel, "刷新已送审").click()
    expect(result).to_contain_text("已撤回第 3 版变更申请")
    expect(result).to_contain_text("已发布的活动保持不变")
    button(rows.last, "查看").click()
    expect(dialog).to_contain_text("第 4 版")
    expect(button(dialog, "确认撤回")).to_be_enabled()
    page.keyboard.press("Escape")
    expect(button(rows.last, "查看")).to_be_focused()
    assert fixture.posts == [target(change)] and fixture.effects == [change]
    assert fixture.pages == [1] * 5 and not fixture.unexpected


def verify_across_pages(page, fixture):
    panel = page.get_by_test_id("submitted-requests")
    rows = page.get_by_test_id("submitted-row")
    dialog = page.get_by_role("dialog", name="核对送审申请")
    first = application(3, 2)
    last = application(4, 2)
    last["submittedAt"] = first["submittedAt"]
    others = [
        dict(application(5), id=f"other-review-{i}", activityId=f"other-activity-{i}",
             title=f"山地训练 · 第 {i} 组")
        for i in range(99)
    ]
    fixture.pending = [first, *others, last]
    before = (fixture.posts.copy(), fixture.effects.copy())
    button(panel, "刷新已送审").click()
    expect(rows).to_have_count(20)
    assert not fixture.comparisons
    button(rows.first, "查看").press("Enter")
    proceed = button(dialog, "继续核对")
    confirm = button(dialog, "确认撤回")
    expect(proceed).to_be_enabled()
    expect(confirm).to_have_count(0)
    assert fixture.comparisons == [1]
    proceed.press("Enter")
    expect(dialog).to_contain_text("无法区分")
    expect(button(dialog, "返回列表")).to_be_focused()
    expect(confirm).to_have_count(0)
    page.keyboard.press("Escape")
    expect(button(rows.first, "查看")).to_be_focused()
    last["submittedAt"] = "2026-12-30T04:56:11Z"
    button(rows.first, "查看").click()
    proceed.click()
    expect(confirm).to_be_enabled()
    expect(button(dialog, "返回列表")).to_be_focused()
    assert fixture.comparisons == [1, 2, 1, 2]
    assert (fixture.posts, fixture.effects) == before
    confirm.press("Enter")
    expect(panel).to_contain_text("已撤回第 2 版发布申请")
    assert fixture.posts == [*before[0], target(first)]
    assert fixture.effects == [*before[1], first]
    assert last in fixture.pending and not fixture.unexpected


def verify_recovery(page, fixture):
    enter(page)
    rows = page.get_by_test_id("submitted-row")
    panel = page.get_by_test_id("submitted-requests")
    dialog = page.get_by_role("dialog", name="核对送审申请")
    result = panel.locator(".submitted-result")
    first, other = fixture.pending
    shortcut = button(panel, "查看原申请")
    original = button(rows.first, "查看")
    second = button(rows.last, "查看")
    fixture.mode = "lost"
    for count in (1, 2):
        original.press("Enter")
        expect(dialog).to_contain_text(first["title"])
        if count == 2:
            expect(dialog).to_contain_text("上次撤回结果仍待核对")
        button(dialog, "确认撤回").press("Enter")
        expect(dialog).to_have_count(0)
        expect(panel).to_contain_text("撤回结果待核对" if count == 1 else "登录状态已失效")
        assert fixture.posts == [target(first)] * count
    button(panel, "重新读取").click()
    expect(result).to_contain_text("撤回结果待核对")
    for link, row in [(shortcut, first), (original, first), (second, other)]:
        for mouse in (True, False):
            if mouse:
                link.click()
            else:
                link.press("Enter")
            expect(dialog).to_contain_text(row["title"])
            back = button(dialog, "返回列表")
            expect(back).to_be_focused()
            if mouse:
                back.click()
            else:
                page.keyboard.press("Escape")
            expect(dialog).to_have_count(0)
            expect(link).to_be_focused()
    assert fixture.pages == [1] * 4 and fixture.posts == [target(first)] * 2
    assert not fixture.effects
    for count, mode in enumerate(("expired", "wrong-code", "wrong-status"), 3):
        fixture.mode = mode
        link = shortcut if mode == "expired" else second
        link.press("Enter")
        button(dialog, "确认撤回").press("Enter")
        expect(dialog).to_have_count(0)
        expect(result).to_contain_text("撤回结果待核对")
        if mode == "expired":
            expect(result).to_contain_text("登录状态已失效")
        else:
            expect(result).not_to_contain_text("登录状态已失效")
        page.reload()
        expect(result).to_contain_text("撤回结果待核对")
        expect(shortcut).to_have_count(1 if mode == "expired" else 2)
        assert fixture.posts == [target(first)] * 3 + [target(other)] * (count-3)
        assert not fixture.effects and not fixture.unexpected


def main():
    fixture = Submitted()
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.environ.get("RP_CHROMIUM", "/usr/bin/chromium"), headless=True
        )
        try:
            context = browser.new_context(viewport={"width": 1280, "height": 800},
                                          timezone_id="America/Los_Angeles",
                                          service_workers="block", has_touch=True)
            context.route("**/*", fixture.route)
            errors = []
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            exercise(page, fixture)
            assert not errors, errors
            print("PASS", "pages", fixture.pages, "posts", len(fixture.posts),
                  "synthetic effects", len(fixture.effects))
            context.close()
            receipt = Submitted()
            context = browser.new_context(viewport={"width": 1280, "height": 800},
                                          service_workers="block")
            context.route("**/*", receipt.route)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            verify_receipt(page, receipt)
            assert not errors, errors
            print("PASS receipt", "pages", receipt.pages, "posts", len(receipt.posts),
                  "synthetic effects", len(receipt.effects))
            verify_across_pages(page, receipt)
            assert not errors, errors
            print("PASS across pages", receipt.pages, receipt.comparisons, len(receipt.posts),
                  len(receipt.effects))
            context.close()
            recovery = Submitted()
            context = browser.new_context(viewport={"width": 1280, "height": 800},
                                          service_workers="block")
            context.route("**/*", recovery.route)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text)
                    if msg.type == "error" and not msg.text.startswith("Failed to load resource") else None)
            verify_recovery(page, recovery)
            assert not errors, errors
            print("PASS recovery", recovery.pages, len(recovery.posts), len(recovery.effects))
        finally:
            browser.close()


if __name__ == "__main__":
    main()
