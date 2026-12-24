# AGENTS.md — SRVF 管理后台协作规则

跨仓业务入口见[父目录业务地图](../_cross-repo/README.md)。

## 分层快测梯子

1. **只改文档、规则或注释**，本地只做轻量校验。用 `git diff --check` 检查差异，核对引用和注释。改协作规则时再跑 `node .claude/hooks/readtax.mjs`、`node .claude/hooks/harness-doctor.mjs` 和 `node .claude/hooks/harness.test.mjs`。
2. **改代码**，本地优先依次运行 `pnpm contract:check`、`node --experimental-strip-types --test tests/*.mjs`、`pnpm typecheck`。按改动补验受影响的功能。
3. **完整检查交给 [GitHub CI](.github/workflows/ci.yml)**。合并前确认 PR 最新提交的适用检查全绿。提交钩子照常执行。

## 默认复用

- 从 [`src/srvf-kit/`](src/srvf-kit/index.ts)（`@/srvf-kit`）引入列表页 `SrvfListPage`、筛选栏 `SrvfFilterBar`、详情页框架 `SrvfDetailShell` 和状态标签 `SrvfStatusTag`。列表加载与分页用 `useSrvfList`。
- 接口报错统一用 [`src/api/srvf-error.ts`](src/api/srvf-error.ts) 的 `bizErrorMessage(error, fallback)` 生成提示，传入当前操作的中文兜底文案。

## UI 铁律

- 优先复用 PureAdmin 的 `PureTableBar`、`pure-table`、`addDialog`、`addDrawer` 和仓内封装。详情用 Element Plus `el-card` 收拢页签，摘要头放状态与右侧操作，字段用带轻边框的 `el-descriptions`，空状态用 `el-empty`。
- 禁止裸标题、裸段落空状态和硬编码颜色。主按钮与链接跟随主题红，盾蓝只用于图表等辅助视觉。字号只用 18px 页面标题、16px 区块标题、14px 正文及加粗小标题、12px 辅助说明。
- 筛选用 `SrvfFilterBar` 或紧凑 inline 表单，常规桌面保持单行，标签左置，查询和重置紧跟字段，低频条件折入更多筛选。表格文字默认左对齐。

## 已拍板现状

首发已上线。贡献分不作为报名门槛。E4 保持关闭；短信与企微已在生产开启可用。不使用 `.cursorignore`。

## 0. 依据与范围

交付结果以用户确认的目标、现有实现和本轮授权为依据。工程细节可在授权范围内自行决定。

**权威源冲突顺序**(高 → 低):

1. 与当前候选匹配的后端契约、生成客户端和实际处理逻辑（字段、枚举及权限码）。先区分本地候选与运行版本。
2. 任务涉及的现行接口说明。报名与考勤以场次参与身份、打卡事件和结算结果为准。组织归属使用 memberships。
3. 本仓的 `AGENTS.md` 优先于 `02-ai-rules.md` 等专题文档。`docs/archive/` 仅供查证历史。

发现会改变业务行为的冲突时，先核实实际版本和需求，超出本轮授权的决定交维护者。

## 1. 业务与工程边界

- **依赖、绕闸和配置**:依赖变更及平台配置顶层字段增删由维护者执行。已有配置字段允许按范围改值。`guard.mjs` 约束依赖命令、跳过提交钩子、抑制注释、源码 `VITE_*` 硬编码兜底和平台配置字段变更。误报交维护者裁定。
- **框架**:禁启用 `asyncRoutes`、禁补 `getMenuList`、禁恢复租户菜单;mock 非契约(演示 URL/字段/角色名全不作数)。
- **红线 1~4**：前端不得发明后端字段、schema、RBAC 码和状态机。接口缺失时记录业务缺口，暂停依赖该接口的部分。
- **仓库与上游**:本业务仓由维护者公开；上游授权限制仍适用，业务改动不回流 starter。
- **轴模型**:页面按**任务**设计不按资源——沿轴下钻(`activityId`/`memberId` 走路由进详情页)≠「选择父级下拉看子资源」拍平反模式(doctor [3] 会 WARN)。
- **掩码回写**:无 `*.read.sensitive` 码时敏感字段返**掩码串或 null**(档案证件号/手机、紧急联系人等);编辑表单提交前必须剔除无权字段(值含 `*` 或 null),靠后端「不发 = 保留」;原样回写 = 掩码覆盖真值。
- **options 上限**:`*/options` 类选择器端点 limit 后端硬上限 **100**(docs-json 未标注);`permissionCodes` 等批量入参同样 ≤100/次分片。
- **本地后端**：`:3000` 是用户自己的进程，返回 502 或连接拒绝时不得自行启动。照常推进不依赖该进程的工作，并据实记录验证缺口。

## 2. 已确认的长期决定

- **3-call 登录**:真实登录 = `POST /api/auth/v1/login` → `GET /api/admin/v1/me` + `GET /api/system/v1/authz/me/effective-permissions`。不得回退到 mock 登录流。
- **auth 申报制**:5 个 auth 文件(`src/api/user.ts` / `src/utils/auth.ts` / `src/utils/http/index.ts` / `src/store/modules/user.ts` / `src/views/login/index.vue`)可随业务 PR 改,但每次必须显式申报——改了哪个 / 改了什么 / 影响面(登录态 · token 生命周期 · 路由守卫);未申报的改动不允许。
- **上游同步**:不反向流 starter(同步只 starter → 本仓 cherry-pick)。
- **演示角色名**:`admin` / `common` / `*:*:*` / `permission:btn:*` 类演示码永不作正式 RBAC 码;真码逐端点查 live 契约(有的端点仅登录态无码)。

## 3. 红区与机器闸

以 [`02-ai-rules.md` §13.1](docs/pure-admin/02-ai-rules.md) 的文件矩阵和 [`.claude/settings.json`](.claude/settings.json) 的实际规则为准。静态规则按 deny、ask、allow 的顺序匹配。框架红区由维护者变更，ask 项须维护者逐次授权，无人值守时默认无权。矩阵里未由机器强制的纪律区仍照原规则执行，包括 layout、style、mock 和基础路由。

[`.claude/hooks/`](.claude/hooks/) 保留拦截、收尾类型检查和文档预算的实现及自测。[`ci.yml`](.github/workflows/ci.yml) 运行 hooks 自测、文档预算和矩阵漂移巡检。hooks 可能失败放行，静态拒绝和临时授权仍按原流程。

## 4. 与后端协作

- 业务接口和页面任务映射看后端 `../srvf-nest-api/docs/handoff/admin-web.md`。字段、枚举和权限核对目标后端的 `/api/docs-json` 及代码，缺口记入对应的 gap-ledger。
- [契约锁](scripts/contract-digest/lock.json)记录后端来源提交和生成制品摘要。同步时只用获核准的后端生成物及对应锁，禁止手改生成客户端或修改锁值来让检查通过。`pnpm contract:check` 核对本仓参与检查的契约文件。

## 5. 验收与授权

- 选择覆盖改动范围的验证，记录实际运行结果和证据。有 UI 行为改动时验证受影响入口。开发登录参见后端 `../srvf-nest-api/docs/handoff/admin-web.md` 的「联调测试账号」。禁止读取相邻仓库的 `.env`。
- [CI](.github/workflows/ci.yml)核对契约、业务测试、lint、类型和构建。`pnpm lint` 会自动写文件，随后用 `git diff --exit-code` 检查。成员名单的[浏览器检查](.github/workflows/render-smoke.yml)由相应 PR 标签触发。合并前核对该提交的适用检查。
- 提交遵守 Husky 钩子，禁止绕过。依赖安装遵守锁文件。合并、发布、部署、切流及操作生产数据库须经维护者明确授权。按 GitHub 的审批范围执行，PR 沿用 squash 合并。
- 修改 `.claude/hooks/**` 时保留其自测，`guard.mjs` 或 `verify.mjs` 的行为变更需维护者授权。并行工作隔离写集，保护他人的改动。

## 6. 文档索引

- `docs/pure-admin/02-ai-rules.md` —— §13.1 文件权限矩阵和相关技术边界。
- [业务页规则](src/views/srvf/AGENTS.md)和[静态路由与菜单约定](src/router/modules/AGENTS.md)按目录查阅。各级 `CLAUDE.md` 仅导入同目录的 `AGENTS.md`。
- [后台接入核对](docs/srvf-integration.md)和[三仓主线与首发验收记录](https://github.com/BA7IEE/srvf-nest-api/blob/main/docs/stage1/PROGRESS.md)用于核对版本和历史证据。
- Claude Code 可用 `/srvf-preflight` 梳理验收依据，用户要求起草交接时可用 `srvf-goal-author`。
- `docs/pure-admin/13-ai-harness.md` —— 改 harness / 权限 / hooks(「为什么这样设计」的权威说明;§13A.8 反转记录 · §13A.9 复审记录)。
- `docs/pure-admin/14-full-version-reference-index.md` —— 完整版交互范式和 `Re*` 组件索引。
