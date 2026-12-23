#!/usr/bin/env python3
"""UX 巡检修复项的本地渲染回归（纯夹具，不连后端）。

覆盖 2026-12-07 UX 巡检报告里第二批的机器可查项：色板、点击热区、裸按钮、页面 h1、
搜索弹窗标题与关闭按钮、空状态文案、设置中心卡片等宽、弹窗宽度三档、表单标签宽度、
深色模式覆盖、手机顶栏与长弹窗吸底。

Run against this worktree's dev server:
  RP_BASE=http://127.0.0.1:8849 RP_LABEL=after uv run --offline --with playwright python tests/render/ux_audit_fixes_render_pass.py
All /api requests are intercepted; this does not exercise a real backend.
退出码 0 = 全通过，1 = 有 FAIL。
"""
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
from simple_activity_render_pass import BASE, Fixture

SHOTS = Path(os.environ.get("RP_SHOT_DIR", "/tmp/srvf-ux-audit-fixes"))
LABEL = os.environ.get("RP_LABEL", "after")

MEMBERS_PATH = "#/srvf/members-domain/members"
INSURANCE_PATH = "#/srvf/members-domain/team-insurance"
POSITION_RULES_PATH = "#/srvf/base-data/position-rules"
SETTINGS_CENTER_PATH = "#/srvf/settings-center"
WORKBENCH_PATH = "#/srvf/workbench/approvals"
PARTICIPATION_PATH = "#/srvf/activities-domain/participation"
ACTIVITIES_PATH = "#/srvf/activities-domain/activities"

MEMBERS = [
    {"id": "member-fixture-0001", "memberNo": "T0001", "realName": "张三", "nickname": None, "label": "张三",
     "gradeCode": "formal", "status": "ACTIVE", "hasAccount": True, "accountStatus": "ACTIVE", "userId": "user-1",
     "createdAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z"},
    {"id": "member-fixture-0002", "memberNo": "T0002", "realName": "李四", "nickname": None, "label": "李四",
     "gradeCode": "volunteer", "status": "INACTIVE", "hasAccount": False, "accountStatus": None, "userId": None,
     "createdAt": "2026-01-02T00:00:00.000Z", "updatedAt": "2026-01-02T00:00:00.000Z"},
]
POLICIES = [
    {"id": "policy-fixture-0001", "insurerName": "测试保险", "policyNumber": "P-0001",
     "coverageStart": "2026-01-01", "coverageEnd": "2026-12-31", "note": None,
     "createdAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z"},
    {"id": "policy-fixture-0002", "insurerName": "测试保险", "policyNumber": "P-0002",
     "coverageStart": "2026-02-01", "coverageEnd": "2027-01-31", "note": "备注",
     "createdAt": "2026-02-01T00:00:00.000Z", "updatedAt": "2026-02-01T00:00:00.000Z"},
]

# 元素测量与对比度计算（在页面里跑，避免把 DOM 拉回 Python）
MEASURE_JS = """
() => {
  const px = v => Math.round(v * 10) / 10;
  const visible = e => {
    const s = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  };
  const box = e => { const r = e.getBoundingClientRect(); return [px(r.width), px(r.height)]; };
  const out = {};
  out.h1 = [...document.querySelectorAll('h1')].filter(visible).map(e => e.textContent.trim());
  out.buttonface = [...document.querySelectorAll('button')].filter(visible)
    .filter(e => getComputedStyle(e).backgroundColor === 'rgb(239, 239, 239)').length;
  out.toolbarIcons = [...document.querySelectorAll('.h-15.justify-between > .flex-ac > svg')].filter(visible).map(box);
  out.tableButtons = [...document.querySelectorAll('.el-table .el-button')].filter(visible).map(box);
  out.checkboxes = [...document.querySelectorAll('.el-table .el-checkbox')].filter(visible).map(box);
  out.breadcrumb = [...document.querySelectorAll('.el-breadcrumb__inner')].filter(visible).map(box);
  out.links = [...document.querySelectorAll('a.el-link')].filter(visible).map(box);
  out.avatarAlt = [...document.querySelectorAll('.el-dropdown-link img')].map(e => e.getAttribute('alt'));
  out.emptyText = [...document.querySelectorAll('.el-table__empty-text')].filter(visible).map(e => e.textContent.trim());
  out.labels = [...document.querySelectorAll('.el-dialog .el-form-item__label')].filter(visible)
    .map(e => px(e.getBoundingClientRect().width));
  return out;
}
"""

CONTRAST_JS = """
(selector) => {
  // color-mix() 的计算结果是 color(srgb r g b)（0–1），其余是 rgb()/rgba()（0–255）
  const channels = c => {
    const nums = c.match(/[\\d.]+/g).map(Number);
    return c.startsWith('color(') ? nums.slice(0, 3).map(v => v * 255) : nums.slice(0, 3);
  };
  const lum = c => {
    const [r, g, b] = channels(c).map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const bgOf = e => {
    for (let n = e; n; n = n.parentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      if (bg && !/rgba\\(0, 0, 0, 0\\)|transparent/.test(bg)) return bg;
    }
    return 'rgb(255, 255, 255)';
  };
  return [...document.querySelectorAll(selector)].map(e => {
    const fg = getComputedStyle(e).color;
    const bg = bgOf(e);
    const l1 = lum(fg), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    return { fg, bg, ratio: Math.round(ratio * 100) / 100 };
  });
}
"""


class AuditFixture(Fixture):
    def __init__(self):
        super().__init__()
        self.permissions = ["*:*:*"]

    def ok(self, route, data):
        route.fulfill(status=200, content_type="application/json",
                      body=json.dumps({"code": 0, "message": "ok", "data": data}))

    def route(self, route):
        path = urlsplit(route.request.url).path
        method = route.request.method
        if method == "GET" and path == "/api/admin/v1/members":
            return self.ok(route, {"items": MEMBERS, "total": len(MEMBERS), "page": 1, "pageSize": 10})
        if method == "GET" and path == "/api/admin/v1/team-insurance-policies":
            return self.ok(route, {"items": POLICIES, "total": len(POLICIES), "page": 1, "pageSize": 10})
        return super().route(route)


def login(page):
    page.goto(BASE + "/#/login")
    page.get_by_placeholder("账号").fill("fixture")
    page.get_by_placeholder("密码").fill("Fixture123456")
    page.get_by_role("button", name="登录", exact=True).click()
    page.wait_for_url(lambda u: "/login" not in u)


def new_page(browser, width, height):
    fixture = AuditFixture()
    context = browser.new_context(viewport={"width": width, "height": height})
    context.route("**/*", fixture.route)
    page = context.new_page()
    login(page)
    return context, page


FAILURES = []


def check(name, condition, detail=""):
    if condition:
        print(f"PASS {name}" + (f" — {detail}" if detail else ""))
    else:
        FAILURES.append(name)
        print(f"FAIL {name}" + (f" — {detail}" if detail else ""))


def all_at_least(boxes, width, height):
    return bool(boxes) and all(b[0] >= width - 0.5 and b[1] >= height - 0.5 for b in boxes)


def settle(page, locator, timeout=3000):
    """等元素出现后再量；修复前的代码里它不存在，等超时后继续，由检查项自己报 FAIL。"""
    try:
        locator.first.wait_for(state="visible", timeout=timeout)
    except PlaywrightTimeoutError:
        pass
    page.wait_for_timeout(700)


def close_dialog(page, dialog):
    """点关闭按钮（修复后）；没有关闭按钮时（修复前）按 Esc，仍关不掉就跳走清场。"""
    btn = dialog.locator(".el-dialog__headerbtn")
    if btn.count() and btn.first.is_visible():
        btn.first.click()
        expect(dialog).to_be_hidden()
        return
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    if dialog.is_visible():
        page.goto(BASE + "/" + MEMBERS_PATH)


def switch_dark_popular(page):
    """走真实的设置面板切换：深色模式 + 流行菜单风格（直接加 html.dark 类不会重算主题色阶）。"""
    page.get_by_title("打开系统配置").click()
    panel = page.locator(".right-panel")
    expect(panel).to_be_visible()
    panel.locator(".pure-segmented-item", has_text="深色").click()
    panel.locator(".pure-segmented-item", has_text="流行").click()
    page.wait_for_timeout(400)
    panel.locator("svg").first.click()
    page.wait_for_timeout(500)
    state = page.evaluate("""() => ({
      dark: document.documentElement.classList.contains('dark'),
      popular: document.documentElement.hasAttribute('data-theme-popular')
    })""")
    check("设置面板切到深色 + 流行", state["dark"] and state["popular"], str(state))


def desktop(browser):
    context, page = new_page(browser, 1440, 900)

    # --- index.html ---
    lang = page.evaluate("document.documentElement.lang")
    viewport = page.evaluate("document.querySelector('meta[name=viewport]').content")
    check("index.html lang=zh-CN", lang == "zh-CN", lang)
    check("viewport 不再禁止缩放", "user-scalable" not in viewport and "maximum-scale" not in viewport, viewport)

    # --- 队员列表：色板 / 热区 / h1 / 裸按钮 ---
    page.goto(BASE + "/" + MEMBERS_PATH)
    expect(page.locator(".el-table__body-wrapper .el-table__row").first).to_be_visible()
    page.wait_for_timeout(400)
    m = page.evaluate(MEASURE_JS)
    check("队员列表恰有 1 个可见 h1", m["h1"] == ["队员列表"], str(m["h1"]))
    check("页面上没有浏览器默认灰底按钮", m["buttonface"] == 0, f"buttonface={m['buttonface']}")
    check("工具栏图标热区 ≥ 24×24", all_at_least(m["toolbarIcons"], 24, 24), str(m["toolbarIcons"]))
    check("表格文字按钮 ≥ 28×28", all_at_least(m["tableButtons"], 28, 28), str(m["tableButtons"][:4]))
    check("表格复选框热区 ≥ 24×24", all_at_least(m["checkboxes"], 24, 24), str(m["checkboxes"][:3]))
    check("面包屑链接高度 ≥ 24", all_at_least(m["breadcrumb"], 0, 24), str(m["breadcrumb"]))
    check("头像有 alt", m["avatarAlt"] == ["用户头像"], str(m["avatarAlt"]))

    table_parts = page.evaluate("""() => {
      const table = document.querySelector('.el-table.srvf-adaptive-table');
      const pagination = document.querySelector('.el-pagination.srvf-adaptive-table');
      return table && pagination && {
        table: parseFloat(getComputedStyle(table).minHeight),
        pagination: parseFloat(getComputedStyle(pagination).minHeight)
      };
    }""")
    check("表身有最低高度且分页条不被撑高",
          table_parts is not None and table_parts["table"] >= 260 and table_parts["pagination"] < 260,
          str(table_parts))

    root_vars = page.evaluate("""() => {
      const s = getComputedStyle(document.documentElement);
      return ['--el-color-success', '--el-color-warning', '--el-color-danger', '--el-color-info',
              '--el-text-color-secondary', '--el-text-color-placeholder'].map(k => s.getPropertyValue(k).trim());
    }""")
    check("浅色语义色板已压深", root_vars == ["#417a25", "#8f6525", "#af4d4d", "#6b6d71", "#6b6d71", "#74767a"], str(root_vars))
    tags = page.evaluate(CONTRAST_JS, ".el-table .el-tag__content")
    check("表格里状态标签文字 ≥ 4.5:1", bool(tags) and all(t["ratio"] >= 4.5 for t in tags), str(tags[:3]))
    name = page.evaluate(CONTRAST_JS, "a.member-name")
    check("成员姓名对比度 ≥ 4.5:1", bool(name) and all(t["ratio"] >= 4.5 for t in name), str(name[:1]))
    filters = page.locator(".srvf-filter-bar").evaluate("""form => ({
      height: form.getBoundingClientRect().height,
      button: getComputedStyle(form.querySelector('button[type="submit"]')).backgroundColor,
      title: getComputedStyle(document.querySelector('.main h1')).fontSize,
      body: getComputedStyle(document.body).fontSize
    })""")
    check("查询与成员姓名共用主题红", filters["button"] == "rgb(196, 0, 27)"
          and bool(name) and all(t["fg"] == filters["button"] for t in name), str(filters))
    check("桌面队员筛选单行", 56 <= filters["height"] <= 64, str(filters))
    check("页面标题 18px，正文 14px", filters["title"] == "18px" and filters["body"] == "14px", str(filters))
    page.screenshot(path=str(SHOTS / f"{LABEL}-members-1440.png"))

    # --- 待办铃铛：展开面板里的裸按钮同样不能带浏览器默认灰底，页脚按钮的上边框要保留 ---
    bell = page.get_by_role("button", name="我的待办", exact=True)
    bell.click()
    todo = page.locator(".todo-panel")
    expect(todo).to_be_visible()
    todo_buttons = page.evaluate("""() => {
      const rows = [...document.querySelectorAll('.todo-panel button')];
      return {
        count: rows.length,
        grey: rows.filter(e => getComputedStyle(e).backgroundColor === 'rgb(239, 239, 239)').length,
        footerBorderTop: getComputedStyle(document.querySelector('.todo-panel__footer')).borderTopWidth
      };
    }""")
    check("待办面板裸按钮无默认灰底、页脚上边框保留",
          todo_buttons["count"] >= 1 and todo_buttons["grey"] == 0 and todo_buttons["footerBorderTop"] == "1px",
          str(todo_buttons))
    bell.click()
    expect(todo).to_be_hidden()

    # --- 设置面板：页宽按钮有可访问名称 ---
    aria = page.evaluate("""() => {
      const b = document.querySelector('button.bg-transparent.flex-c.w-full');
      return b ? { label: b.getAttribute('aria-label'), title: b.getAttribute('title'), type: b.getAttribute('type') } : null;
    }""")
    check("设置面板页宽按钮有可访问名称", aria is not None and aria["label"] == "自定义页宽" and aria["type"] == "button", str(aria))

    # --- 两个搜索弹窗：标题 + 关闭按钮 ---
    page.get_by_role("button", name="找功能", exact=True).click()
    search = page.locator(".pure-search-dialog")
    expect(search).to_be_visible()
    check("「找功能」弹窗有标题", search.locator(".el-dialog__title").inner_text().strip() == "找功能")
    check("「找功能」弹窗有关闭按钮", search.locator(".el-dialog__headerbtn").is_visible())
    close_dialog(page, search)

    page.get_by_role("button", name="搜业务记录", exact=True).click()
    global_search = page.locator(".srvf-global-search-dialog")
    expect(global_search).to_be_visible()
    check("「搜业务记录」弹窗有标题", global_search.locator(".el-dialog__title").inner_text().strip() == "搜业务记录")
    check("「搜业务记录」弹窗有关闭按钮", global_search.locator(".el-dialog__headerbtn").is_visible())
    close_dialog(page, global_search)

    # --- 队保单：弹窗宽度 600 / 标签宽度 96 ---
    page.goto(BASE + "/" + INSURANCE_PATH)
    expect(page.locator(".el-table__body-wrapper .el-table__row").first).to_be_visible()
    page.get_by_role("button", name="新建保单", exact=True).click()
    dialog = page.locator(".el-dialog:visible").first
    expect(dialog).to_be_visible()
    page.wait_for_timeout(400)
    width = dialog.evaluate("e => Math.round(e.getBoundingClientRect().width)")
    check("新建保单弹窗宽 600", width == 600, f"width={width}")
    m = page.evaluate(MEASURE_JS)
    check("表单标签宽度统一 96", bool(m["labels"]) and all(w == 96 for w in m["labels"]), str(m["labels"]))
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    check("Esc 能关闭弹窗", not dialog.is_visible())

    # --- 职务规则：空状态给下一步提示 ---
    page.goto(BASE + "/" + POSITION_RULES_PATH)
    expect(page.locator(".el-table__empty-text").first).to_be_visible()
    m = page.evaluate(MEASURE_JS)
    check("职务规则空状态有下一步提示", m["emptyText"] == ["暂无职务规则；可清空筛选条件，或点「新建规则」添加"], str(m["emptyText"]))

    # --- 设置中心：同组卡片等宽，高级区有底色 ---
    page.goto(BASE + "/" + SETTINGS_CENTER_PATH)
    expect(page.locator(".settings-links").first).to_be_visible()
    grid = page.evaluate("""() => {
      const groups = [...document.querySelectorAll('.settings-links')].map(ul =>
        [...ul.querySelectorAll('.settings-link')]
          .map(li => Math.round(li.getBoundingClientRect().width))
          .filter(w => w > 0));
      const adv = document.querySelector('.settings-advanced');
      const card = document.querySelector('.settings-link');
      return {
        groups: groups.filter(g => g.length),
        advancedBg: adv ? getComputedStyle(adv).backgroundColor : null,
        cardBg: card ? getComputedStyle(card).backgroundColor : null
      };
    }""")
    widths = {w for g in grid["groups"] for w in g}
    # 亚像素取整会让同宽卡片差 1px（252.5 → 252 / 253），按 1px 容差判等宽
    check("设置中心各组卡片等宽", len(widths) == 1 or max(widths) - min(widths) <= 1, str(grid["groups"]))
    check("高级区底色与卡片不同", grid["advancedBg"] not in (None, grid["cardBg"]), f"{grid['advancedBg']} vs {grid['cardBg']}")
    page.locator(".settings-advanced .el-collapse-item__header").first.click()
    page.wait_for_timeout(400)
    page.screenshot(path=str(SHOTS / f"{LABEL}-settings-center-1440.png"))

    # --- 工作台 / 参与月报：页面级 h1（等页面自己的 h1 出现、离场过渡收尾后再数） ---
    page.goto(BASE + "/" + WORKBENCH_PATH)
    settle(page, page.locator("h1.summary-title"))
    m = page.evaluate(MEASURE_JS)
    check("工作台恰有 1 个 h1", m["h1"] == ["工作台待办列表"], str(m["h1"]))
    page.goto(BASE + "/" + PARTICIPATION_PATH)
    settle(page, page.get_by_role("heading", name="参与月报", level=1))
    m = page.evaluate(MEASURE_JS)
    check("参与月报恰有 1 个 h1", m["h1"] == ["参与月报"], str(m["h1"]))

    # --- 深色模式 ---
    page.goto(BASE + "/" + MEMBERS_PATH)
    expect(page.locator(".el-table__body-wrapper .el-table__row").first).to_be_visible()
    switch_dark_popular(page)
    dark = page.evaluate("""() => ({
      tagTitle: getComputedStyle(document.querySelector('.tags-view .tag-title')).color,
      sidebarActive: getComputedStyle(document.querySelector('.el-menu-item.is-active.nest-menu > *')).color,
      redOnDark: getComputedStyle(document.documentElement).getPropertyValue('--srvf-red-on-dark').trim()
    })""")
    check("深色页签标题 #a3a3a3", dark["tagTitle"] == "rgb(163, 163, 163)", dark["tagTitle"])
    check("深色侧栏激活项用浅红", dark["sidebarActive"] == "rgb(255, 107, 120)", dark["sidebarActive"])
    check("深色 --srvf-red-on-dark 已定义", dark["redOnDark"] == "#ff6b78", dark["redOnDark"])
    name = page.evaluate(CONTRAST_JS, "a.member-name")
    check("深色成员姓名 ≥ 4.5:1", bool(name) and all(t["ratio"] >= 4.5 for t in name), str(name[:1]))
    primary_tag = page.evaluate(CONTRAST_JS, ".el-tag--primary .el-tag__content")
    if primary_tag:
        check("深色主色标签文字 ≥ 4.5:1", all(t["ratio"] >= 4.5 for t in primary_tag), str(primary_tag[:2]))
    page.screenshot(path=str(SHOTS / f"{LABEL}-members-dark-1440.png"))

    page.goto(BASE + "/" + WORKBENCH_PATH)
    expect(page.locator(".summary-item-value").first).to_be_visible()
    page.wait_for_timeout(500)
    kpi = page.evaluate(CONTRAST_JS, ".summary-item-value")
    check("深色 KPI 数字 ≥ 3:1（大字）", bool(kpi) and all(t["ratio"] >= 3 for t in kpi), str(kpi[:3]))
    context.close()


def mobile(browser):
    context, page = new_page(browser, 390, 844)
    page.goto(BASE + "/" + MEMBERS_PATH)
    expect(page.locator(".el-table__body-wrapper .el-table__row").first).to_be_visible()
    page.wait_for_timeout(400)
    nav = page.evaluate("""() => {
      const shown = sel => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display !== 'none'; };
      return {
        mobile: !!document.querySelector('.navbar--mobile'),
        username: shown('.navbar--mobile .el-dropdown-link p'),
        fullscreen: shown('#full-screen'),
        themeMode: shown('#header-theme-mode'),
        sidebarTitle: shown('.sidebar-logo-container .sidebar-title')
      };
    }""")
    check("手机顶栏收起用户名 / 全屏 / 主题模式", nav["mobile"] and not nav["username"] and not nav["fullscreen"] and not nav["themeMode"], str(nav))
    check("侧栏收起时标题不外露", not nav["sidebarTitle"], str(nav))

    page.goto(BASE + "/" + ACTIVITIES_PATH)
    entry = page.get_by_test_id("simple-entry")
    expect(entry.get_by_role("button", name="新建活动", exact=True)).to_be_enabled()
    entry.get_by_role("button", name="新建活动", exact=True).click()
    dialog = page.locator(".el-dialog:visible").first
    expect(dialog).to_be_visible()
    page.wait_for_timeout(500)
    sticky = page.evaluate("""() => {
      const d = document.querySelector('.el-dialog:not([style*="display: none"])');
      const a = d.querySelector('.srvf-dialog-actions');
      if (!a) return null;
      const r = a.getBoundingClientRect();
      return {
        position: getComputedStyle(a).position,
        dialogHeight: Math.round(d.getBoundingClientRect().height),
        actionsBottom: Math.round(r.bottom),
        viewport: window.innerHeight
      };
    }""")
    check("手机长弹窗操作区吸底", sticky is not None and sticky["position"] == "sticky" and sticky["actionsBottom"] <= sticky["viewport"] + 1, str(sticky))
    page.screenshot(path=str(SHOTS / f"{LABEL}-simple-dialog-390.png"))
    context.close()


def main():
    SHOTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        desktop(browser)
        mobile(browser)
        browser.close()
    if FAILURES:
        print(f"FAILED ({len(FAILURES)}): " + "; ".join(FAILURES))
        sys.exit(1)
    print(f"PASS: UX audit fixes render checks ({LABEL}); screenshots in {SHOTS}")


if __name__ == "__main__":
    main()
