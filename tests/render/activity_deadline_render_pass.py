"""Confirm a fresh initial request against the Beijing cutoff, on loopback only."""
from datetime import datetime, timedelta
import os
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from publish_review_render_pass import BASE, LIST, ReviewerFixture


def verify(browser, zone, width, boundary, delta):
    ctx = browser.new_context(timezone_id=zone, service_workers='block',
                              viewport={'width': width, 'height': 820}, has_touch=width == 390)
    try:
        fixture = ReviewerFixture()
        # Keep the session, frozen source and target dates aligned with the test clock.
        fixture.review = json.loads(json.dumps(fixture.review).replace('2099-', '2027-')
                                    .replace('T03:00:00.000Z', 'T09:00:00.123Z')
                                    .replace('T02:40:00.000Z', 'T08:40:00.123Z'))
        activity = fixture.review['snapshot']['activity']
        activity['registrationDeadline'] = ('2027-12-01T04:00:00.789Z' if boundary == 'deadline'
                                            else activity['endAt'])
        fixture.review['snapshot']['base']['activity'].update(activity)
        at = datetime.fromisoformat(activity['registrationDeadline'].replace('Z', '+00:00'))
        ctx.route('**/*', lambda r: fixture.route(r) if urlsplit(r.request.url).netloc == urlsplit(BASE).netloc
                  else r.abort('blockedbyclient'))
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.clock.install(time=at - timedelta(minutes=1))
        page.goto(BASE + '/#/login')
        page.get_by_placeholder('账号').fill('fixture')
        page.get_by_placeholder('密码').fill('L' * 35 + '7!')
        page.get_by_role('button', name='登录', exact=True).click()
        page.wait_for_url(lambda url: '/login' not in url)
        page.goto(BASE + "/#" + LIST, wait_until="networkidle")
        # This reviewer only has the publish queue. Open the selected queue's row directly.
        expect(page.locator(".queue-nav [aria-current=true]")).to_contain_text("活动发布审核")
        expect(page.get_by_test_id("publish-review-list").locator("[aria-busy=true]")).to_have_count(0)
        page.wait_for_load_state("networkidle")
        page.get_by_role('button', name="核对申请", exact=True).click()
        expect(page).to_have_url(BASE + "/#/srvf/workbench/publish-reviews/" + fixture.review["id"])
        expect(page.get_by_role('heading', name='冻结的合成培训', exact=True)).to_be_visible()
        expect(page.get_by_role('button', name='通过并发布', exact=True)).to_be_enabled()
        expected = "12:00:00.789" if boundary == "deadline" else "17:00:00.123"
        expect(page.locator(".summary").first).to_contain_text(expected)
        page.get_by_role('button', name='通过并发布', exact=True).click()
        dialog = page.get_by_role('dialog')
        dialog.locator('.el-checkbox').click()
        confirm = dialog.get_by_role('button', name='确认通过并发布', exact=True)
        expect(confirm).to_be_enabled()
        page.clock.set_fixed_time(at + timedelta(milliseconds=delta))
        confirm.tap() if width == 390 else confirm.press('Enter')
        expect(dialog).to_be_hidden()
        allowed = delta < 0 or (delta == 0 and boundary == 'deadline')
        if not allowed:
            message = '报名截止时间已过' if boundary == 'deadline' else '活动结束时间已过'
            warning = page.locator(".el-alert").get_by_text(message + '，本次未通过。请退回给发起人调整时间。', exact=True)
            expect(warning).to_be_visible()
            expect(page.get_by_role('button', name='退回修改', exact=True)).to_be_enabled()
            warning.scroll_into_view_if_needed()
        assert len(fixture.posts) == len(fixture.commands) == int(allowed)
        assert fixture.review['status'] == ('approved' if allowed else 'pending')
        assert not errors and not fixture.unexpected, (errors, fixture.unexpected)
        if os.getenv('RP_SHOT_DIR'):
            tag = f'{zone.split("/")[-1]}-{width}-{boundary}-{delta}'
            page.screenshot(path=str(Path(os.environ['RP_SHOT_DIR']) / f'{tag}.png'))
        print(zone, width, boundary, delta, 'posts', len(fixture.posts),
              'accepted', len(fixture.commands), 'status', fixture.review['status'], flush=True)
    finally:
        ctx.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('RP_CHROMIUM', '/usr/bin/chromium'),
                                     headless=True)
        try:
            for zone, width in [('UTC', 390), ('Asia/Shanghai', 1300)]:
                for boundary in ['deadline', 'end']:
                    for delta in [-1, 0, 1]:
                        verify(browser, zone, width, boundary, delta)
        finally:
            browser.close()
