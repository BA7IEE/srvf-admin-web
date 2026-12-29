"""Two independent tabs and read-only recovery. Every API response is synthetic."""
import copy
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from simple_review_clone_render_pass import HeldFixture, await_count, records
from simple_review_render_pass import BASE, ID, LIST, check_waiting

SHOTS = Path(os.environ.get("RP_SHOT_DIR", "/tmp/srvf-review-current"))
DETAIL = BASE + "/#" + LIST + "/" + ID + "/simple-draft"
OTHER = "review-other-activity-0001"


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def login(page):
    page.goto(BASE + "/#/login")
    page.get_by_placeholder("账号").fill("fixture")
    page.get_by_placeholder("密码").fill("L" * 35 + "7!")
    button(page, "登录").click()
    page.wait_for_url(lambda u: "/login" not in u)
    page.goto(DETAIL)


def begin(page, recovery=False):
    button(page, "继续核对上次提审" if recovery else "核对并提交审核").click()
    page.locator(".review-confirmation-check").click()
    action = button(page, "确认核对上次提审" if recovery else "确认提交发布审核")
    expect(action).to_be_enabled()
    return action


def send(page, fixture, count):
    begin(page).evaluate("b=>{b.click();b.click()}")
    await_count(page, fixture, count)


def settled(page):
    page.wait_for_load_state("networkidle")
    expect(page.get_by_test_id("simple-review").locator(".is-loading")).to_have_count(0)


def progress(page, *, focused=False):
    check_waiting(page, focused=focused)
    expect(page.locator(".cockpit-header__title .el-tag")).to_have_text("审核中")
    expect(page.get_by_test_id("simple-draft")).to_contain_text("暂不可编辑")
    expect(button(page, "撤回申请")).to_have_count(0)
    expect(page.get_by_test_id("review-progress")).to_contain_text("活动尚未发布")
    expect(button(page, "继续核对上次提审")).to_have_count(0)
    expect(button(page, "确认核对上次提审")).to_have_count(0)
    expect(button(page, "编辑活动")).to_have_count(0)
    text = page.locator("body").inner_text()
    for word in ("本标签页还有一笔提审需要核对", "上次提交的结果仍待确认", "已确认第", "已提交发布审核"):
        assert word not in text, word


def record_other_activity(page):
    # Copy a valid shape to a distinct activity slot; the implementation must
    # never clear a whole account or a whole tab to resolve this activity.
    return page.evaluate("""([id,other])=>{
        const k=Object.keys(sessionStorage).find(k=>k.startsWith("srvf:simple-review:") && k.includes(id))
        const v=JSON.parse(sessionStorage.getItem(k))
        v.body.operationKey="unrelated-review-operation"
        sessionStorage.setItem(k.replace(id,other),JSON.stringify(v))
        return v
    }""", [ID, OTHER])


def two_tabs(a, f):
    login(a)
    b = a.context.new_page()
    b.goto(DETAIL)
    first, second = begin(a), begin(b)
    first.click()
    await_count(a, f, 1)
    second.click()
    await_count(b, f, 2)
    operations = copy.deepcopy(f.requests)
    assert operations[0]["operationKey"] != operations[1]["operationKey"]
    assert operations[0]["expectedDraftHash"] == operations[1]["expectedDraftHash"]
    other = record_other_activity(b)
    f.finish(0)
    settled(a)
    assert len(f.reviews) == 1
    def reject(index):
        f.held[index].fulfill(status=409, json={"code": 20032, "message": "活动已有待处理的发布审核"})
    reject(1)
    settled(b)
    a.bring_to_front()
    check_waiting(a, own=1, focused=True)
    b.bring_to_front()
    expect(b.get_by_test_id("simple-review").get_by_role("group", name="审核进度", exact=True)).to_be_visible()
    progress(b, focused=True)
    print("same activity, distinct operation keys, winner and 20032", len(f.requests), len(f.reviews), flush=True)
    b.reload()
    settled(b)
    if button(b, "刷新审核状态").count():
        button(b, "刷新审核状态").click()
        settled(b)
    b.screenshot(path=str(SHOTS / "two-tab-progress.png"))
    if button(b, "继续核对上次提审").count():
        button(b, "继续核对上次提审").click()
        settled(b)
        if b.locator(".review-confirmation-check").count():
            b.locator(".review-confirmation-check").click()
            button(b, "确认核对上次提审").click()
            b.wait_for_timeout(450)
            if len(f.held) > 2:
                reject(2)
                settled(b)
    print("reload + check", len(f.requests), "POST", len(f.reviews), "review", len(records(b)), "remaining", flush=True)
    assert f.requests == operations and len(f.reviews) == 1
    assert records(b) == [other] and not records(a)
    progress(b)
    assert not b.evaluate("Object.keys(sessionStorage).some(k=>k.startsWith('srvf:simple-review-receipt:'))")
    f.draft["review"]["status"] = "returned"
    f.draft["editable"] = True
    f.bump()
    next(iter(f.reviews.values()))["status"] = "returned"
    b.reload()
    expect(button(b, "编辑活动")).to_be_enabled()
    send(b, f, 3)
    assert f.requests[2]["operationKey"] not in [x["operationKey"] for x in operations]
    assert f.requests[2]["expectedDraftHash"] == f.draft["draftHash"]
    f.finish(2)
    settled(b)
    assert len(f.reviews) == 2 and records(b) == [other]
    print("return then explicitly resubmit", len(f.requests), "POST", len(f.reviews), "reviews")


def lost_response(page, f):
    login(page)
    send(page, f, 1)
    f.post_mode = "lost-after"
    f.finish(0)
    settled(page)
    progress(page, focused=True)
    assert not records(page)
    page.reload()
    settled(page)
    progress(page)
    assert not records(page) and len(f.requests) == len(f.reviews) == 1
    print("lost receipt, pending is visible", len(f.requests), "POST", len(f.reviews), "review")


def new_review_before_confirmation(page, f):
    login(page)
    send(page, f, 1)
    f.post_mode = "lost-before"
    f.finish(0)
    settled(page)
    button(page, "暂时关闭，稍后核对").click()
    retry = begin(page, recovery=True)
    f.draft.update(review={"id": "other-tab", "status": "pending", "requestType": "initial"}, editable=False)
    f.bump()
    retry.click()
    settled(page)
    progress(page, focused=True)
    assert len(f.requests) == 1 and not f.reviews and not records(page)
    print("another request arrived during confirmation; one original attempt, no new POST, no local review")


def waiting_then_returned(page, f):
    login(page)
    first = begin(page)
    f.draft.update(review={"id": "another-pending", "status": "pending", "requestType": "initial"}, editable=False)
    f.bump()
    first.click()
    settled(page)
    progress(page, focused=True)
    notice = page.get_by_text("已有申请，无需再次提交", exact=True)
    expect(notice).to_be_visible()
    expect(page.get_by_test_id("review-confirmation")).to_have_count(0)
    expect(page.get_by_test_id("simple-review")).not_to_contain_text("核对已保存的活动安排后提交")
    f.draft["review"]["status"] = "returned"
    f.draft["editable"] = True
    f.bump()
    button(page, "刷新审核状态").click()
    expect(button(page, "核对并提交审核")).to_be_enabled()
    expect(notice).to_have_count(0)
    assert not records(page) and not f.requests and not f.reviews
    print("another tab won before first POST; returned after refresh, no stale progress, no extra POST")


def pending_while_offline(page, f):
    login(page)
    send(page, f, 1)
    f.get_fail = True
    f.post_mode = "already-pending"
    f.finish(0)
    settled(page)
    assert records(page) == [{"body": f.requests[0], "pendingConflict": True}]
    expect(button(page, "继续核对上次提审")).to_have_count(0)
    expect(button(page, "刷新审核状态")).to_be_enabled()
    button(page, "刷新审核状态").click()
    settled(page)
    assert len(f.requests) == 1 and not f.reviews
    f.get_fail = False
    page.reload()
    settled(page)
    progress(page)
    assert not records(page) and len(f.requests) == 1 and not f.reviews
    print("20032 + unavailable GET + reload: one rejected POST, other tab's review never counted as ours")


def lost_access(page, f):
    login(page)
    send(page, f, 1)
    f.post_mode = "lost-before"
    f.finish(0)
    settled(page)
    button(page, "暂时关闭，稍后核对").click()
    current = BASE + "/api/admin/v1/activities/" + ID + "/simple-draft"
    for http, code in ((403, 30100), (404, 20001)):
        page.route(current, lambda r: r.fulfill(status=http, json={"code": code, "message": "无权读取此草稿"}))
        button(page, "继续核对上次提审").click()
        settled(page)
        print("denied GET", http, code, "visible draft", f.draft["title"] in page.locator("body").inner_text(), flush=True)
        expect(page.get_by_text("无法确认你仍是草稿发起人，请返回活动列表重新核对。", exact=True)).to_be_visible()
        expect(page.get_by_test_id("simple-review")).to_have_count(0)
        assert f.draft["title"] not in page.locator("body").inner_text()
        assert records(page) == [{"body": f.requests[0]}] and not f.reviews and len(f.requests) == 1
        page.unroute(current)
        page.reload()
        expect(button(page, "继续核对上次提审")).to_be_enabled()
    print("lost read access: no pending replay, draft removed, same operation preserved for restored access")


def rebind_during_read(page, f):
    login(page)
    send(page, f, 1)
    f.post_mode = "lost-before"
    f.finish(0)
    settled(page)
    button(page, "暂时关闭，稍后核对").click()
    old = records(page)
    assert old == [{"body": f.requests[0]}]
    url = BASE + "/api/admin/v1/activities/" + ID + "/simple-draft"
    held = []
    page.route(url, lambda r: held.append(r))
    button(page, "继续核对上次提审").click()
    for _ in range(200):
        if held:
            break
        page.wait_for_timeout(10)
    assert len(held) == 1 and held[0].request.method == "GET"
    user = f.user
    f.member = "replacement-member"
    late = dict(f.draft, title="原队员的旧版标题",
                review={"id": "old-member-review", "status": "returned", "requestType": "initial"})
    held[0].fulfill(status=200, json={"code": 0, "message": "ok", "data": late})
    expect(page.get_by_text("登录信息已改变，请重新加载草稿", exact=True)).to_be_visible()
    expect(page.get_by_test_id("simple-review")).to_have_count(0)
    assert late["title"] not in page.locator("body").inner_text()
    assert records(page) == old and not f.reviews and len(f.requests) == 1
    page.unroute(url)
    f.draft.update(review=None, editable=True)
    f.bump()
    page.reload()
    expect(button(page, "核对并提交审核")).to_be_enabled()
    expect(button(page, "继续核对上次提审")).to_have_count(0)
    assert f.user == user and records(page) == old
    send(page, f, 2)
    assert f.requests[1]["operationKey"] != f.requests[0]["operationKey"]
    f.finish(1)
    settled(page)
    assert records(page) == old and len(f.reviews) == 1 and len(f.requests) == 2
    print("late GET after same-account binding change: old pending operation isolated; one new explicit submission")


def validation_rejection(page, f):
    login(page)
    send(page, f, 1)
    other = record_other_activity(page)
    f.held[0].fulfill(status=400, json={"code": 40000, "message": "报名条件不符合"})
    settled(page)
    result = page.get_by_test_id("review-progress")
    expect(result).to_be_focused()
    expect(result).to_be_in_viewport(ratio=1)
    expect(result).to_contain_text("本次送审未受理")
    expect(result).to_contain_text("报名条件不符合")
    expect(result).not_to_contain_text("结果仍待确认")
    expect(button(page, "编辑活动")).to_be_enabled()
    page.keyboard.press("Tab")
    expect(button(page, "编辑活动")).to_be_focused()
    expect(button(page, "继续核对上次提审")).to_have_count(0)
    assert records(page) == [other] and not f.reviews and len(f.requests) == 1
    page.reload()
    button(page, "编辑活动").click()
    title = page.locator(".el-form-item").filter(has=page.locator("label", has_text="活动标题")).first.locator("input")
    expect(title).to_have_value(f.draft["title"])
    title.fill("修订后重新核对的培训")
    button(page, "保存草稿").click()
    summary = page.get_by_test_id("simple-draft")
    expect(summary).to_contain_text("草稿已保存，请核对活动安排。")
    expect(summary).not_to_contain_text("本次送审未受理")
    expect(button(page, "核对并提交审核")).to_be_enabled()
    assert len(f.saves) == 1 and len(f.requests) == 1 and not f.reviews
    button(page, "核对并提交审核").click()
    expect(page.get_by_test_id("review-confirmation")).to_contain_text("修订后重新核对的培训")
    submit = button(page, "确认提交发布审核")
    expect(submit).to_be_disabled()
    page.locator(".review-confirmation-check").click()
    submit.press("Enter")
    await_count(page, f, 2)
    assert f.requests[0]["operationKey"] != f.requests[1]["operationKey"]
    assert f.requests[0]["expectedDraftHash"] != f.requests[1]["expectedDraftHash"] == f.draft["draftHash"]
    f.finish(1)
    settled(page)
    check_waiting(page, own=1, focused=True)
    expect(summary).not_to_contain_text("请核对活动安排")
    expect(summary).not_to_contain_text("本次送审未受理")
    assert records(page) == [other] and len(f.requests) == 2 and len(f.reviews) == 1


def validation_then_unavailable(page, f):
    login(page)
    send(page, f, 1)
    f.get_fail = True
    f.held[0].fulfill(status=400, json={"code": 20016, "message": "报名截止时间不正确"})
    settled(page)
    expect(button(page, "编辑活动")).to_be_disabled()
    expect(button(page, "继续核对上次提审")).to_have_count(0)
    assert records(page) == [{"body": f.requests[0], "validationRejected": True}]
    f.get_fail = False
    page.reload()
    settled(page)
    expect(button(page, "编辑活动")).to_be_enabled()
    assert len(f.requests) == 1 and not f.reviews and not records(page)


def check_unresolved_read(page, f, *, attempts, rejected=False, failed=False):
    area = page.get_by_test_id("review-progress")
    before = records(page)
    button(page, "刷新审核状态").click()
    settled(page)
    expect(area).to_be_focused()
    expect(area.get_by_role("alert")).to_have_count(1)
    expect(area).not_to_contain_text("请先刷新审核状态")
    expect(area).to_contain_text("继续核对可能按原版本再次送审")
    expect(button(page, "编辑活动")).to_be_disabled()
    if failed:
        expect(area).to_contain_text("未能读取最新审核状态")
        expect(area).not_to_contain_text("已刷新")
    else:
        expect(area).to_contain_text("已刷新，当前未显示待审申请")
        expect(area).not_to_contain_text("未能读取最新审核状态")
    if rejected:
        expect(area).to_contain_text("报名条件不符合")
        if not failed:
            expect(area).to_contain_text("上次提交的结果仍待确认")
    elif not failed:
        expect(area).to_contain_text("暂时无法确认是否提交成功")
    assert records(page) == before == [{"body": f.requests[0]}]
    assert len(f.requests) == attempts and not f.reviews and not f.saves


def validation_after_unknown(page, f):
    login(page)
    send(page, f, 1)
    f.held[0].fulfill(status=503, json={"code": 50000, "message": "暂时无法送审"})
    settled(page)
    progress_area = page.get_by_test_id("review-progress")
    expect(progress_area).to_be_focused()
    expect(progress_area.get_by_role("alert")).to_have_count(1)
    expect(page.get_by_test_id("simple-draft")).not_to_contain_text("尚未提交审核")
    expect(button(page, "编辑活动")).to_be_disabled()
    expect(page.get_by_test_id("review-confirmation")).to_contain_text("若发布时开放招募")
    check_unresolved_read(page, f, attempts=1)
    button(page, "暂时关闭，稍后核对").click()
    begin(page, recovery=True).click()
    await_count(page, f, 2)
    f.held[1].fulfill(status=400, json={"code": 40000, "message": "报名条件不符合"})
    settled(page)
    expect(page.get_by_test_id("review-progress")).to_contain_text("上次提交的结果仍待确认")
    expect(button(page, "编辑活动")).to_be_disabled()
    assert records(page) == [{"body": f.requests[0]}] and f.requests[0] == f.requests[1]
    button(page, "暂时关闭，稍后核对").click()
    check_unresolved_read(page, f, attempts=2, rejected=True)
    f.get_fail = True
    check_unresolved_read(page, f, attempts=2, rejected=True, failed=True)
    f.get_fail = False
    check_unresolved_read(page, f, attempts=2, rejected=True)
    button(page, "返回活动列表").click()
    expect(button(page, "留在此页")).to_be_focused()
    button(page, "离开，稍后核对").click()
    page.wait_for_url(lambda u: "/simple-draft" not in u)
    page.goto(DETAIL)
    button(page, "刷新审核状态").click()
    settled(page)
    assert records(page) == [{"body": f.requests[0]}] and len(f.requests) == 2 and not f.reviews
    begin(page, recovery=True).click()
    await_count(page, f, 3)
    f.finish(2)
    settled(page)
    check_waiting(page, own=1, focused=True)
    assert f.requests == [f.requests[0]] * 3 and len(f.reviews) == 1 and not records(page)


def main():
    SHOTS.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("RP_CHROMIUM", "/usr/bin/chromium"), headless=True)
        for run in (two_tabs, lost_response, new_review_before_confirmation, waiting_then_returned,
                    pending_while_offline, lost_access, rebind_during_read, validation_rejection,
                    validation_then_unavailable, validation_after_unknown):
            ctx = browser.new_context(service_workers="block", viewport={"width": 1300, "height": 809})
            f = HeldFixture()
            f.reset()
            f.qualifications_present = False
            ctx.route("**/*", lambda r: f.route(r) if urlsplit(r.request.url).netloc == urlsplit(BASE).netloc else r.abort("blockedbyclient"))
            errors = []
            ctx.on("page", lambda p: p.on("pageerror", lambda err: errors.append(str(err))))
            def trace(r):
                path = urlsplit(r.url).path
                if path.startswith("/api/admin/v1/") and path.endswith(("/me", "/simple-draft", "/publish-reviews")):
                    print(r.method, path.rsplit("/", 1)[-1], flush=True)
            ctx.on("request", trace)
            page = ctx.new_page()
            page.set_default_timeout(10000)
            try:
                run(page, f)
                assert not f.unexpected and not errors, (f.unexpected, errors)
                print("PASS", run.__name__, flush=True)
            finally:
                ctx.close()
        browser.close()


if __name__ == "__main__":
    main()
