# src/views/srvf — local rules (loaded on demand)

跨仓业务入口见[父目录业务地图](../../../../_cross-repo/README.md)。

本目录是 SRVF 业务页。登录、接口字段和权限以根 `AGENTS.md` §2、§4 的契约和后端 handoff 为准。组件索引见 `docs/pure-admin/14-full-version-reference-index.md`。

## 优先复用 `src/srvf-kit/`

- [证书工作台](members-domain/certificates-workbench/index.vue)用 `SrvfListPage`、`SrvfFilterBar` 和 `SrvfStatusTag` 组合列表。分页和加载复用 `useSrvfList`，见[列表逻辑](members-domain/certificates-workbench/utils/hook.ts)。
- 详情页优先使用 `SrvfDetailShell`，见[活动详情](activities-domain/activities/cockpit.vue)。接口报错用 [`bizErrorMessage(error, fallback)`](../../api/srvf-error.ts)。

## UI 铁律

- 优先复用 PureAdmin 的 `PureTableBar`、`pure-table`、`addDialog`、`addDrawer` 和仓内封装。详情用 Element Plus `el-card` 收拢页签，摘要头放状态与右侧操作，字段用带轻边框的 `el-descriptions`，空状态用 `el-empty`。
- 禁止裸标题、裸段落空状态和硬编码颜色。主按钮与链接跟随主题红，盾蓝只用于图表等辅助视觉。字号只用 18px 页面标题、16px 区块标题、14px 正文及加粗小标题、12px 辅助说明。
- 筛选用 `SrvfFilterBar` 或紧凑 inline 表单，常规桌面保持单行，标签左置，查询和重置紧跟字段，低频条件折入更多筛选。表格文字默认左对齐。

## 两种被许可的页面范式（不要为每张表发明第三种）

SRVF 业务页只允许这两种形状。**范式 A 是默认**；当一个实体需要"进得去、能在它内部跨资源操作"时用**范式 B**，而不是再并列加一张菜单表。

### 范式 A · CRUD 资源列表（现状默认）

- 列表页优先使用 `SrvfListPage`（已封装 `PureTableBar` 和 `pure-table`），业务逻辑放在 `utils/hook.ts`，按需配 `form.vue`。侧栏菜单挂在 `src/router/modules/srvf-*.ts` 的可见子路由下。
- 适用：一种资源的增删改查 / 审批。已有实例：字典 / 组织 / 队员 / 活动 / 报名 / 证书。
- 列表是数据，不是终点——若该资源还要"钻进某一行做下一步"，配一个范式 B 入口，别再拆并列菜单。

### 范式 B · 实体详情 / 任务作战室页（连线，不是新岛）

把"某个实体 + 它名下的若干子资源"收进一页，让任务在一处流转，而不是逼用户回侧栏另选菜单再按标题搜。

- **入口**：由范式 A 的**列表行** `router.push` 进入（行上一个"管理/详情"按钮 + `useRouter()`），**不是侧栏菜单项**。
- **路由**：加到**静态** `src/router/modules/srvf.ts`（不开 asyncRoutes），路径带实体 id（`.../activities/:id`）；`meta.showLink: false`（侧栏不显）+ `meta.activePath` 指回列表路径（停留时列表菜单保持高亮，见 [types/router.d.ts:55](../../../types/router.d.ts)）。route `name` 仍须等于页面 `defineOptions({ name })`（§13.3.6）。
- **收 id**：经**路由参数** `useRoute().params.id` 取实体 id（不传 query 也行；该路由不入 `keepAlive` → 每次进来重新挂载，`params.id` 在 setup 取一次即可靠）。
- **复用既有 hook，不重写**：内嵌既有的 list `utils/hook.ts`——把"父实体 id 的来源"从页内**下拉**换成**路由参数**即可；审批 / CRUD handler 一行不改、不复制，直接调同一个 hook 暴露的它们。为此 hook 接受**可选外部 id**（`useXxx(externalId?)`：传了 → 固定该 id、不渲染/不加载下拉；不传 → 维持独立菜单页现状）。**改造 hook 必须向后兼容**：独立菜单页（无参调用）回归不破是硬指标。
- **承载**：实体头部信息 + 头部级动作（如发布/取消，复用既有 API + `hasPerms` 码门）+ 多 `el-tabs` 跨子资源（报名 / 考勤…），各 tab 复用对应 list hook。
- 活动详情使用 activities-domain/activities/cockpit.vue 核对报名、实到和打卡记录；结算按场次处理。

两种范式均沿用静态路由和 `Re*` 组件。框架文件权限按根 `AGENTS.md` §3 执行。

## Do

- 按上面的范式实现列表和详情，优先复用 `@/srvf-kit` 与 `Re*` 组件。契约未就绪的部分保留明确占位（§13.3.1、§13.3.4）。
- **按任务设计页面,不止 CRUD 列表**(第二种被许可范式,沿后端仓 `../srvf-nest-api/docs/handoff/admin-web.md` §1 轴模型):后端把报名/考勤/证书等建成**嵌套子资源**(`activities/:id/registrations`、`members/:id/certificates`…)。这类该做成**详情页/作战室**——进一个活动看它的报名/考勤 tab、进一个队员看它的证书/履历 tab,`activityId`/`memberId` **从路由参数**取,不在页面顶部摆"选择活动/队员"下拉。沿轴下钻(详情页)+ 跨轴横扫(工作台,按 status)是两种互补任务视图。
- 弹窗用 `addDialog`、**抽屉用 `addDrawer`**（`@/components/ReDrawer`，2026-07-28 起为本仓抽屉范式）：`*-drawer.vue` 只写内容（无 `visible` model、无 `<el-drawer>` 外壳，`onMounted` 里自己加载），hook 里 `addDrawer({title, size, hideFooter?, contentRenderer: () => h(Cmp, props)})`；"底部确定=保存"型用 `defineExpose({save})` + `beforeSure`（范例 `src/views/srvf/system/rbac/utils/hook.ts`）。只有作战室页那种与页内 state 强耦合的内嵌抽屉才保留 `<el-drawer>`。
- Put API calls in `src/api/srvf-*.ts`; align types to **`/api/docs-json`**, not the guide's abbreviated field names (several drift — e.g. `userId` / `avatarKey` / `effectiveRoles`).
- Gate page / button visibility with `v-auth` / `hasPerms` using **real permission codes** (e.g. `member.read.record`) — codes come from each endpoint's `[rbac: <code>]` summary in live `/api/docs-json` or backend `../srvf-nest-api/prisma/seed.ts`（数量随后端演进，以 live 为准）. Never `*:*:*` / `permission:btn:*`.
- Where the contract isn't ready, still mark backend-dependent fields / flows / states with an explicit `placeholder` note.
- Business stores: new files with an `srvf*` prefix (§13.1). No `any`; must pass `pnpm typecheck` (§13.3.5).
- Menu stays frontend-static + `permissions[]`-filtered; backend has no menu-tree endpoint (asyncRoutes P0 prohibition unchanged).

## Don't

- ⛔ Invent backend fields / enums / schema / RBAC / activity states (red lines 1–4). Consume the contract; if you'd have to "decide" a backend concern, STOP — that is the backend's job.
- ⛔ **把嵌套子资源拍平成"顶级菜单 + 手选父级下拉"**(报名页选活动 / 考勤页选活动 / 证书页选队员)。这把后端已建好的父子关系在 UI 层扔掉 = 上下文丢失。看到自己在写"请先选择一个 X 才能看 Y",STOP——Y 该长在 X 的详情页 tab 里(见上方 Do 的"按任务设计页面" + 后端仓 `../srvf-nest-api/docs/handoff/admin-web.md` §1)。
- ⛔ Copy backend contracts / mock / RBAC from the full-version reference repo (AGENTS.md §6 · 14-index 行) — UI patterns only.
