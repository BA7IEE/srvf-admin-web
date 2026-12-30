"""Activity timestamps, including evidence readback, against synthetic local HTTP only."""
import os
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from daily_workflows_render_pass import ADMIN, BASE, DailyFixture, login

AT = "2026-12-31T17:30:00Z"
LOCAL = "2027-01-01 01:30"
ACTIVITY = ADMIN + "activities/training-1"


def instant(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


class ClockFixture(DailyFixture):
    def __init__(self):
        super().__init__()
        self.permissions = [
            "activity.read.record", "activity-registration.read.record",
            "activity-registration.approve.record", "attendance.read.sheet",
        ]
        self.registrations = [dict(self.registrations[0], registeredAt=AT)]
        self.punch_reads = []
        self.bounds = []

    def route(self, route):
        request = route.request
        url = urlsplit(request.url)
        if url.netloc != urlsplit(BASE).netloc or request.method != "GET":
            return super().route(route)
        path = url.path

        def ok(data):
            return route.fulfill(json={"code": 0, "message": "ok", "data": data})

        def page(items):
            size = int(parse_qs(url.query)["pageSize"][0])
            return ok(dict(items=items, total=len(items), page=1, pageSize=size))

        if path == ADMIN + "activities" and "dateFrom" in parse_qs(url.query):
            q = parse_qs(url.query)
            start, end = q["dateFrom"][0], q["dateTo"][0]
            self.bounds.append((start, end))
            included = instant(start) <= instant(AT) <= instant(end)
            return page([dict(self.activities[0], startAt=AT, endAt="2026-12-31T19:30:00Z")] if included else [])

        if path == ACTIVITY:
            return ok(dict(self.activities[0], startAt=AT, endAt="2026-12-31T19:30:00Z",
                           registrationModeCode="admin_only", visibilityCode="department"))
        if path == ACTIVITY + "/positions":
            return ok([])
        if path == ACTIVITY + "/registrations":
            return page([dict(self.registrations[0], statusCode="cancelled",
                              reviewedAt="2026-12-31T17:32:05Z", cancelledAt="2026-12-31T17:35:19Z")])
        if path == ACTIVITY + "/check-ins":
            self.punch_reads.append(int(parse_qs(url.query)["pageSize"][0]))
            return page([dict(id=f"punch-{i}", activityId="training-1", registrationId=f"signup-{i}",
                              member=dict(id=f"member-{i}", label=f"合成队员{i}"), checkInAt=AT,
                              checkOutAt=end, checkInDistance=None, checkOutDistance=None,
                              geoVerified=False, outOfRange=False, createdAt=AT, updatedAt=AT)
                         for i, end in enumerate(["2026-12-31T18:05:00Z", None])])
        if path == ACTIVITY + "/feedbacks":
            return page([dict(id="feedback-1", activityId="training-1", label="合成队员",
                              rating=4, comment="合成评价", createdAt=AT)])
        if path in (ACTIVITY + "/feedback-summary", ACTIVITY + "/participation-summary"):
            return ok(None)
        if path == "/api/app/v1/my/managed-activities/training-1":
            return route.fulfill(status=404, json={"code": 20004, "message": "未找到", "data": None})
        if path.startswith("/api/system/v1/dict-options/"):
            return ok([])
        return super().route(route)


def check_calendar(p, fixture, zone, width, failures):
    """Check the visible date, marker and exact GETs independently of the device clock."""
    cal = p.locator(".el-calendar")
    months = {
        "12": ("2026-11-30T16:00:00.000Z", "2026-12-31T15:59:59.999Z"),
        "01": ("2026-12-31T16:00:00.000Z", "2027-01-31T15:59:59.999Z"),
        "02": ("2027-01-31T16:00:00.000Z", "2027-02-28T15:59:59.999Z"),
    }

    def step(label, month, selected, marker, button=None, read=False):
        before = len(fixture.bounds)
        if button:
            cal.get_by_role("button", name=button, exact=True).click()
        elif label == "manual":
            cal.locator("td.current").get_by_text("18", exact=True).click()
        # A month change is expected to make a single GET. In-month clicks make none.
        p.wait_for_load_state("networkidle")
        expect(cal.locator(".el-loading-mask:visible")).to_have_count(0)
        current = cal.locator("td.current")
        title = cal.locator(".el-calendar__title").inner_text()
        chosen = cal.locator("td.current.is-selected .cal-day").all_inner_texts()
        today = current.locator('[aria-current="date"]').all_inner_texts()
        # The library may retain a device-local class. Only Beijing today should be highlighted.
        rings = current.locator(".cal-day").evaluate_all(
            "els => els.filter(el => getComputedStyle(el).boxShadow !== 'none').map(el => el.innerText)")
        plain_colors = current.locator('.cal-day:not([aria-current])').evaluate_all(
            "els => [...new Set(els.map(el => getComputedStyle(el).color))]")
        events = current.locator(".cal-dots").evaluate_all("els => els.map(el => el.title)")
        reads = fixture.bounds[before:]
        print("CAL", zone, width, label, title, chosen, today, rings, plain_colors, events, reads, flush=True)
        expected_title = ("2026" if month == "12" else "2027") + f" 年 {int(month)} 月"
        if (title != expected_title or chosen != [selected] or today != marker or
                rings != marker or len(plain_colors) != 1 or reads != ([months[month]] if read else []) or
                events != (["山地训练 1"] if month == "01" else [])):
            failures.append(("calendar", label))
        if os.environ.get("RP_SHOT_DIR") and label in ("direct", "manual", "dec", "again", "outside", "midnight"):
            cal.screenshot(path=str(Path(os.environ["RP_SHOT_DIR"]) /
                                    f"{zone.split('/')[-1]}-{width}-{label}.png"), animations="disabled")

    step("initial", "01", "01", ["01"])
    step("direct", "01", "01", ["01"], "今天")
    step("manual", "01", "18", ["01"])
    step("reset", "01", "01", ["01"], "今天")
    step("dec", "12", "01", [], "上个月", True)
    step("jan", "01", "01", ["01"], "下个月", True)
    step("feb", "02", "01", [], "下个月", True)
    step("again", "01", "01", ["01"], "上个月", True)
    step("today", "01", "01", ["01"], "今天")
    step("away", "02", "01", [], "下个月", True)
    step("outside", "01", "01", ["01"], "今天", True)
    p.clock.set_fixed_time(instant("2026-12-31T15:59:59.999Z"))
    step("before-midnight", "12", "31", ["31"], "今天", True)
    p.clock.set_fixed_time(instant("2026-12-31T16:00:00.000Z"))
    step("midnight", "01", "01", ["01"], "今天", True)
    p.clock.set_fixed_time(instant(AT))


def check(browser, zone, width):
    fixture = ClockFixture()
    context = browser.new_context(timezone_id=zone, viewport={"width": width, "height": 900},
                                  service_workers="block")
    context.route("**/*", fixture.route)
    p = context.new_page()
    p.clock.set_fixed_time(datetime(2026, 12, 31, 17, 30, tzinfo=timezone.utc))
    errors = []
    p.on("pageerror", lambda error: errors.append(str(error)))
    failures = []

    def verify(name, area, expected):
        expect(area).to_be_visible()
        text = area.inner_text()
        for value in expected:
            if value not in text:
                failures.append((name, value))
        print(zone, width, name, " ".join(text.split())[:320], flush=True)
        if os.environ.get("RP_SHOT_DIR"):
            area.scroll_into_view_if_needed()
            p.screenshot(path=str(Path(os.environ["RP_SHOT_DIR"]) /
                                  f"{zone.split('/')[-1]}-{width}-{name}.png"), animations="disabled")

    try:
        login(p)
        row = p.locator(".el-table__row:visible").first
        expect(row).to_contain_text("山地训练")
        verify("queue", row, [LOCAL])
        p.wait_for_load_state("networkidle")
        january = ("2026-12-31T16:00:00.000Z", "2027-01-31T15:59:59.999Z")
        if fixture.bounds.count(january) != 2 or not any(end == "2027-01-01T15:59:59.999Z" for _, end in fixture.bounds):
            failures.append(("calendar-queries", fixture.bounds))
        day = p.locator(".el-calendar-table td.current .cal-cell").filter(
            has=p.locator('.cal-dots[title="山地训练 1"]'))
        if day.all_inner_texts() != ["01"]:
            failures.append(("calendar", day.all_inner_texts()))
        print("calendar", zone, width, day.all_inner_texts(), fixture.bounds, flush=True)
        if os.environ.get("RP_SHOT_DIR"):
            p.locator(".el-calendar").scroll_into_view_if_needed()
            p.screenshot(path=str(Path(os.environ["RP_SHOT_DIR"]) /
                                  f"{zone.split('/')[-1]}-{width}-calendar.png"), animations="disabled")
        check_calendar(p, fixture, zone, width, failures)
        row.locator(".registration-activity").click()
        expect(p.get_by_role("heading", name="山地训练 1", exact=True)).to_be_visible()
        p.get_by_role("tab", name="报名").first.click()
        registration = p.locator("#pane-registrations .el-table__row").first
        verify("registration", registration, [LOCAL + ":00", "2027-01-01 01:32:05", "2027-01-01 01:35:19"])
        p.get_by_role("tab", name="签到与考勤").first.click()
        punches = p.locator("#pane-checkins .activity-table .el-table__body").first
        expect(punches).to_contain_text("未签退")
        verify("punches", punches, [LOCAL, "2027-01-01 02:05", "未签退"])
        review = p.get_by_role("region", name="打卡凭据核对")
        review.get_by_role("button", name="跨页核对打卡凭据").click()
        expect(review).to_contain_text("未记录")
        verify("evidence", review.locator(".el-table__body"), [LOCAL, "2027-01-01 02:05", "未记录"])
        p.get_by_role("tab", name="参与核对与评价").first.click()
        feedback = p.locator(".el-table__row:visible").filter(has_text="合成评价").first
        verify("feedback", feedback, [LOCAL])
        print("reads", fixture.punch_reads, "writes", fixture.writes, "errors", errors,
              "unexpected", fixture.unexpected, flush=True)
        assert len(fixture.punch_reads) == 2 and fixture.punch_reads[-1] == 100
        assert not fixture.writes and not errors and not fixture.unexpected
        return failures
    finally:
        context.close()


if __name__ == "__main__":
    assert urlsplit(BASE).hostname in ["localhost", "127.0.0.1"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            failures = {(z, w): check(browser, z, w) for z in ("UTC", "Asia/Shanghai") for w in (1300, 390)}
            print(failures)
            assert not any(failures.values())
        finally:
            browser.close()
