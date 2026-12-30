"""Browser checks for the owner's explicit direct publish. All network writes are intercepted."""
import os
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from simple_activity_render_pass import BASE, ID, ORG, Fixture, snapshot, iso_shift

POINT = "东岸二组，装备区集合"
TITLE = "松林水域救援训练"
EFFECTIVE = f"/api/admin/v1/activity-publish-reviews/effective/{ID}"


class Publisher(Fixture):
    def __init__(self):
        super().__init__()
        self.permissions.append("activity.publish.record")
        self.draft = snapshot(dict(
            title=TITLE, location="松林水库东岸", startAt="2027-01-11T01:00:00.000Z",
            endAt="2027-01-11T04:30:00.000Z", isOnline=False, defaultPlaceVisibilityCode="public"
        ))
        d = self.draft
        d["instance"]["registrationModeCode"] = "admin_only"
        d["session"].update(checkInOpenAt=d["startAt"], checkInCloseAt=iso_shift(d["startAt"], 20),
                            checkOutOpenAt=iso_shift(d["endAt"], -20), checkOutCloseAt=d["endAt"])
        d["position"]["attendanceRoleCode"] = "volunteer"
        d["places"] = d["places"][:1]
        d["places"][0]["inline"].update(instruction=POINT, coordinate=dict(
            longitude=112.5, latitude=23.5, coordinateSystemCode="wgs84"
        ))
        # A legacy draft can carry the point in its primary place alone.
        d["locationSupplement"] = None
        self.previews, self.confirms, self.targets = [], [], []
        self.mode = "ok"

    def target(self):
        d = self.draft
        base = dict(startAt=d["startAt"], endAt=d["endAt"], capacity=12, locationSupplement=POINT)
        return dict(
            activityId=ID, organizationId=ORG, organizationName="测试组织", statusCode=d["statusCode"],
            title=TITLE, registrationModeCode=d["instance"]["registrationModeCode"], visibilityCode="department",
            isOnline=False, isPublicRegistration=d["instance"]["registrationModeCode"]=="open_apply", requiresInsurance=False,
            overview=dict(**base, location=d["location"], locationLongitude="112.5", locationLatitude="23.5"),
            sessions=[dict(**base, sessionId=d["session"]["id"], name=d["session"]["name"],
                           locationText=d["location"], longitude="112.5", latitude="23.5")]
        )

    def route(self, route):
        req = route.request
        url = urlsplit(req.url)
        if url.netloc != urlsplit(BASE).netloc:
            return route.abort("blockedbyclient")

        def ok(data):
            route.fulfill(status=200, json=dict(code=0, message="ok", data=data))

        if self.mode == "filtered":
            if url.path == f"/api/app/v1/my/managed-activities/{ID}":
                return ok(dict(activity=dict(self.draft["instance"], id=ID, organizationId=ORG, statusCode="draft",
                                             allocationModeCode="first_come", isPublicRegistration=False),
                               initiator=dict(id=self.member), counts=dict(sessions=1),
                               publishReview=dict(status=None)))
            if url.path == EFFECTIVE + "/target":
                self.targets.append("filtered")
                return ok(dict(items=[]))
        if url.path == EFFECTIVE + "/target":
            target = self.target()
            if self.mode == "same-name-other-org":
                target["organizationId"] = "another-test-org"
            if self.mode == "closed-target":
                target["isPublicRegistration"] = False
            self.targets.append(target["organizationId"])
            return ok(dict(items=[target] if self.draft["editable"] else []))
        if url.path == EFFECTIVE + "/preview":
            assert req.method == "POST" and req.post_data_json == {"intent": "publish_now"}
            self.previews.append(req.post_data_json)
            target = self.target()
            if self.mode == "same-name-other-org":
                target["organizationId"] = "another-test-org"
            if self.mode in ("closed-target", "closed-preview"):
                target["isPublicRegistration"] = False
            if self.mode in ("wider", "rebound"):
                target["visibilityCode"] = "internal"
            if self.mode == "rebound":
                self.member = "new-bound-member"
            if self.mode == "no-scope":
                del target["visibilityCode"]
            if self.mode == "offline":
                return route.abort("failed")
            if self.mode == "empty":
                target["sessions"] = []
            if self.mode == "omitted":
                target["overview"]["locationSupplement"] = ""
                target["sessions"][0]["locationSupplement"] = ""
            return ok(dict(**target, before=target["sessions"], previousOverview=target["overview"],
                           recipientCount=0, snapshotHash="d" * 64))
        if url.path == EFFECTIVE + "/confirm":
            body = req.post_data_json
            assert req.method == "POST" and body["confirmation"] is True
            assert body["intent"] == "publish_now" and body["expectedSnapshotHash"] == "d" * 64
            assert body["operationKey"]
            self.confirms.append(body)
            if self.mode == "lost":
                self.mode = "ok"
                return route.abort("failed")
            self.draft.update(statusCode="published", editable=False)
            return ok(dict(activityId=ID, receiptId="publish-only-once"))
        return super().route(route)


def repeat_at_point(page, action, *, touch=False):
    action.scroll_into_view_if_needed()
    box = action.bounding_box()
    point = [round(box["x"] + box["width"] / 2), round(box["y"] + box["height"] / 2)]
    assert action.evaluate("(b, p) => b.contains(document.elementFromPoint(...p))", point)
    for count in (1, 2):
        if touch:
            page.touchscreen.tap(*point)
        else:
            page.mouse.move(*point)
            page.mouse.down(click_count=count)
            page.mouse.up(click_count=count)
        page.wait_for_timeout(120 if count == 1 else 350)


def check_immediate_escape(browser):
    f = Publisher()
    f.draft["instance"]["registrationModeCode"] = "open_apply"
    context = browser.new_context(viewport={"width": 1280, "height": 800}, has_touch=True,
                                  service_workers="block", timezone_id="Asia/Shanghai")
    context.route("**/*", f.route)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    page.goto(BASE + "/#/login")
    page.get_by_placeholder("账号").fill("fixture")
    page.get_by_placeholder("密码").fill("Fixture123456")
    button("登录").click()
    page.get_by_role("link", name="活动列表", exact=True).click()
    button("我的草稿").click()
    page.get_by_role("link", name=TITLE, exact=True).click()
    opener = button("核对并发布")
    dialog = page.get_by_role("dialog")
    expect(opener).to_be_enabled()
    page.evaluate("""() => {
        document.addEventListener("click", e => {
            if (e.isTrusted) window.hits.push(e.target.matches(".el-overlay-dialog"))
        }, true)
        document.addEventListener("keydown", e => {
            if (e.key === "Escape")
                window.escapedInside = e.isTrusted && !!e.target.closest(".el-dialog")
        }, true)
    }""")
    for width, height in [(1280, 800), (1024, 640), (390, 844)]:
        page.set_viewport_size({"width": width, "height": height})
        touch = width == 390
        press = page.touchscreen.tap if touch else page.mouse.click
        for delay in range(160, 231, 10):
            opener.scroll_into_view_if_needed()
            box = opener.bounding_box()
            point = [round(box["x"] + box["width"] / 2), round(box["y"] + box["height"] / 2)]
            assert opener.evaluate("(b, p) => b.contains(document.elementFromPoint(...p))", point)
            previews = len(f.previews)
            page.evaluate("window.hits = []; window.escapedInside = false")
            press(*point)
            page.wait_for_timeout(delay)
            press(*point)
            # No locator, focus repair or frame between the second click and the key.
            page.keyboard.press("Escape")
            hits, inside = page.evaluate("[window.hits, window.escapedInside]")
            assert len(hits) == 2 and (touch or hits[1]) and inside, (width, delay, hits, inside)
            expect(dialog).to_be_hidden()
            expect(opener).to_be_focused()
            assert len(f.previews) <= previews + 1 and not f.confirms

    # Escape can cancel a slow preview, but cannot cancel an in-flight confirmation.
    page.set_viewport_size({"width": 1280, "height": 800})
    pending = []
    preview = BASE + EFFECTIVE + "/preview"
    page.route(preview, pending.append, times=1)
    with page.expect_request(preview):
        opener.press("Enter")
    expect(button("返回草稿")).to_be_focused()
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    expect(opener).to_be_focused()
    with page.expect_response(preview):
        f.route(pending.pop())
    assert not f.confirms
    opener.press("Enter")
    confirm = BASE + EFFECTIVE + "/confirm"
    page.route(confirm, pending.append, times=1)
    with page.expect_request(confirm):
        button("确认直接发布").press("Enter")
    page.keyboard.press("Escape")
    expect(button("返回草稿")).to_be_focused()
    assert len(pending) == 1
    f.route(pending.pop())
    expect(dialog).to_be_hidden()
    expect(page.get_by_role("heading", name=TITLE, exact=True)).to_be_focused()
    assert len(f.confirms) == 1 and not f.unexpected and not errors
    context.close()
    print("PASS immediate Escape after repeated click, cancelled late preview and protected confirmation")


def check_touch_recovery(browser):
    f = Publisher()
    f.draft["instance"]["registrationModeCode"] = "open_apply"
    f.mode = "offline"
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True,
                                  service_workers="block", timezone_id="Asia/Shanghai")
    context.route("**/*", f.route)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    page.goto(BASE + "/#/login")
    page.get_by_placeholder("账号").fill("fixture")
    page.get_by_placeholder("密码").fill("Fixture123456")
    button("登录").click()
    page.get_by_role("heading", name="工作台待办列表").or_(
        page.get_by_role("heading", name="开始工作")
    ).first.wait_for()
    if page.locator(".hamburger-container").is_visible():
        page.locator(".hamburger-container").click()
    page.get_by_role("link", name="活动列表", exact=True).click()
    if page.locator(".app-mask").is_visible():
        page.mouse.click(374, 186)
    button("我的草稿").click()
    page.get_by_role("link", name=TITLE, exact=True).click()
    button("核对并发布").click()
    retry = button("重新读取预览")
    expect(retry).to_be_enabled()
    dialog = page.get_by_role("dialog")
    f.mode = "lost"
    repeat_at_point(page, retry, touch=True)
    confirm = button("确认直接发布")
    expect(confirm).to_be_enabled()
    assert dialog.evaluate("d => d.contains(document.activeElement)")
    assert len(f.previews) == 2 and not f.confirms
    repeat_at_point(page, confirm, touch=True)
    recover = button("用原操作重试")
    assert len(f.confirms) == 1, "second tap repeated the operation without an explicit retry"
    expect(recover).to_be_enabled()
    assert dialog.evaluate("d => d.contains(document.activeElement)")
    recover.press("Enter")
    expect(dialog).to_be_hidden()
    expect(page.get_by_text("活动已发布", exact=True).first).to_be_visible()
    expect(page.get_by_role("heading", name=TITLE, exact=True)).to_be_focused()
    assert len(f.confirms) == 2 and f.confirms[0] == f.confirms[1]
    assert not f.unexpected and not errors
    context.close()
    print("PASS repeat touch at preview retry, confirm and lost receipt: explicit same-operation recovery only")


def main():
    f = Publisher()
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("RP_CHROMIUM", "/usr/bin/chromium"), headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block",
                                      timezone_id="America/Los_Angeles")
        context.route("**/*", f.route)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(BASE + "/#/login")

        def button(name):
            return page.get_by_role("button", name=name, exact=True)

        page.get_by_placeholder("账号").fill("fixture")
        page.get_by_placeholder("密码").fill("Fixture123456")
        button("登录").click()
        page.get_by_role("link", name="活动列表", exact=True).click()
        button("我的草稿").click()
        page.get_by_role("link", name=TITLE, exact=True).click()
        opener = button("核对并发布")
        expect(opener).to_be_enabled()
        draft_url = page.url
        expect(page.get_by_test_id("simple-draft")).to_contain_text(POINT)
        expect(page.get_by_test_id("simple-draft")).to_contain_text("由管理员安排")
        expect(page.get_by_test_id("simple-draft")).not_to_contain_text("先到先得")
        dialog = page.get_by_role("dialog")
        confirm = button("确认直接发布")
        repeat_at_point(page, opener)
        expect(confirm).to_be_enabled()
        expect(dialog).to_have_count(1)
        for text in (TITLE, "09:00", "12:30", POINT, "12 人", "由管理员安排", "不发送公开招募通知"):
            expect(dialog).to_contain_text(text)
        expect(dialog).not_to_contain_text("报名不保证录取")
        expect(dialog).not_to_contain_text("可能直接录取")
        assert len(f.previews) == 1 and not f.confirms
        expect(button("返回草稿")).to_be_focused()
        for key in ["Tab"] * 5 + ["Shift+Tab"] * 5:
            page.keyboard.press(key)
            assert dialog.evaluate("d => d.contains(document.activeElement)")
        page.keyboard.press("Escape")
        expect(dialog).to_be_hidden()
        expect(opener).to_be_focused()
        assert not f.confirms
        print("PASS synthetic owner route, location, allocation, preview only, keyboard loop, focus restored")

        check_immediate_escape(browser)
        check_touch_recovery(browser)
        for mode in ("empty", "omitted", "offline"):
            f.mode = mode
            opener.click()
            expect(button("重新读取预览")).to_be_enabled()
            expect(confirm).to_have_count(0)
            if mode == "omitted":
                expect(dialog).to_contain_text("集合点")
            button("返回草稿").click()
            expect(opener).to_be_focused()
            assert not f.confirms
        # Both previews have zero change recipients. Only the open one may recruit.
        f.draft["instance"]["registrationModeCode"] = "open_apply"
        f.mode = "lost"
        page.reload()
        expect(opener).to_be_enabled()
        opener.evaluate("b => { b.click(); b.click() }")
        expect(confirm).to_be_enabled()
        assert len(f.previews) == 5
        notice = "发布时可能向活动可见范围内的队员发送招募通知"
        expect(dialog).to_contain_text(notice)
        expect(dialog).not_to_contain_text("不发送")
        expect(dialog).not_to_contain_text("通知 0")
        expect(dialog).to_contain_text("开放申请，报名不保证录取")
        expect(dialog).to_contain_text("当前草稿")
        expect(dialog).to_contain_text("可能直接录取或进入候补")
        expect(dialog).not_to_contain_text("保证人工审核")
        confirm.evaluate("b => { b.click(); b.click() }")
        retry = button("用原操作重试")
        expect(retry).to_be_enabled()
        expect(dialog).to_contain_text("这次可能直接发布")
        expect(dialog).not_to_contain_text("系统会先查回执")
        expect(dialog).to_contain_text(notice)
        expect(dialog).not_to_contain_text("已发送")
        expect(dialog).to_contain_text("开放申请，报名不保证录取")
        expect(dialog).not_to_contain_text("当前草稿")
        expect(dialog).not_to_contain_text("可能直接录取")
        assert len(f.confirms) == 1
        repeat_at_point(page, retry)
        expect(dialog).to_be_hidden()
        expect(page.get_by_text("活动已发布", exact=True).first).to_be_visible()
        expect(page.get_by_role("heading", name=TITLE, exact=True)).to_be_focused()
        assert len(f.confirms) == 2 and f.confirms[0] == f.confirms[1]
        assert len(f.previews) == 5 and not f.unexpected and not errors
        print("PASS missing sessions, missing saved point, offline, double click, lost receipt, same-key recovery")

        # New synthetic trial. Match identifiers, even when both departments have the same display name.
        f.__init__()
        f.mode = "same-name-other-org"
        page.goto(draft_url)
        page.reload()
        refresh = button("返回并刷新草稿")
        for mode, next_mode, reason in (
            ("same-name-other-org", "wider", "承办组织"),
            ("wider", "no-scope", "活动可见范围"),
            ("no-scope", "ok", "无法核实活动的可见范围"),
        ):
            opener.click()
            expect(refresh).to_be_focused()
            expect(dialog.get_by_role("button")).to_have_count(1)
            expect(dialog).to_contain_text(reason)
            expect(dialog).to_contain_text("核对身份，重新读取草稿和发布范围")
            expect(dialog).not_to_contain_text("确认后将立即发布")
            expect(confirm).to_have_count(0)
            expect(button("重新读取预览")).to_have_count(0)
            gap = dialog.evaluate("""d => d.querySelector("button.el-button").getBoundingClientRect().top
                - d.querySelector('[role="alert"]').getBoundingClientRect().bottom""")
            assert gap >= 12 and not f.confirms
            if mode == "same-name-other-org":
                assert not f.previews
            f.mode = next_mode
            start, targets, previews = len(f.reads), len(f.targets), len(f.previews)
            refresh.press("Enter")
            expect(dialog).to_be_hidden()
            expect(opener).to_be_enabled()
            expect(page.get_by_role("heading", name=TITLE, exact=True)).to_be_focused()
            assert ("GET", "/api/admin/v1/me") in f.reads[start:]
            assert any(m == "GET" and path.endswith("/simple-draft") for m, path in f.reads[start:])
            assert len(f.targets) == targets + 1 and len(f.previews) == previews and not f.confirms

        opener.click()
        expect(confirm).to_be_enabled()
        expect(dialog).to_contain_text("仅承办部门可见 · 测试组织")
        assert len(f.previews) == 3 and not f.confirms
        # Even an inconsistent reread carrying the old version cannot authorize a different audience.
        f.draft["instance"]["visibilityCode"] = "internal"
        confirm.press("Enter")
        expect(refresh).to_be_focused()
        expect(confirm).to_have_count(0)
        expect(dialog).to_contain_text("活动可见范围与草稿不一致")
        assert len(f.previews) == 3 and not f.confirms and not f.unexpected and not errors
        print("PASS wrong department, wider or absent audience and conflicting final reread: zero confirm POST")
        f.draft["instance"]["visibilityCode"] = "department"
        f.mode = "rebound"
        refresh.click()
        expect(opener).to_be_enabled()
        opener.click()
        expect(button("重新加载草稿")).to_be_visible()
        expect(dialog).to_have_count(0)
        expect(page.get_by_test_id("simple-draft")).not_to_contain_text(TITLE)
        assert len(f.previews) == 4 and not f.confirms and not f.unexpected and not errors
        print("PASS identity change while reading preview hides old content and blocks confirmation")

        # The simple draft has a mode only. Either authoritative read can reveal a closed entry.
        f.__init__()
        f.draft["instance"]["registrationModeCode"] = "open_apply"
        f.mode = "closed-target"
        page.reload()
        for next_mode, previews in (("closed-preview", 0), ("ok", 1)):
            opener.click()
            expect(refresh).to_be_focused()
            expect(dialog).to_contain_text("申请入口已关闭")
            expect(dialog).not_to_contain_text("可能直接录取")
            expect(dialog).not_to_contain_text("可能向活动可见范围")
            expect(confirm).to_have_count(0)
            assert len(f.previews) == previews and not f.confirms
            f.mode = next_mode
            page.keyboard.press("Enter")
            expect(dialog).to_be_hidden()
            expect(opener).to_be_enabled()
            expect(page.get_by_role("heading", name=TITLE, exact=True)).to_be_focused()
        opener.click()
        expect(confirm).to_be_enabled()
        expect(dialog).to_contain_text("开放申请，报名不保证录取")
        page.keyboard.press("Escape")
        expect(opener).to_be_focused()
        assert len(f.previews) == 2 and not f.confirms and not f.unexpected and not errors
        print("PASS closed application target or preview blocks confirmation, fresh matching settings recover")
        # The server filters inconsistent drafts before offering a direct publish target.
        f.mode = "filtered"
        for scope, mode, message in (("department", "open_apply", "申请入口已关闭"),
                                     ("invitation", None, "未设置报名方式")):
            d = f.draft["instance"]
            d["visibilityCode"] = scope
            if mode:
                d["registrationModeCode"] = mode
            else:
                d.pop("registrationModeCode")
            page.reload()
            expect(page.get_by_text(message, exact=False).first).to_be_visible()
            expect(page.get_by_role("button", name="编辑活动", exact=True)).to_be_enabled()
            expect(page.get_by_role("button", name="核对并提交审核")).to_have_count(0)
            expect(opener).to_have_count(0)
            assert f.targets[-1] == "filtered" and len(f.previews) == 2 and not f.confirms
        assert not f.unexpected and not errors
        print("PASS filtered inconsistent draft has edit access without fallback submission")
        browser.close()


if __name__ == "__main__":
    main()
