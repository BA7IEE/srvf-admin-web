# SRVF 管理后台协作规则

先弄清谁从哪个入口来、要处理哪一条、怎样知道办成了。先查当前分支和在途改动，接手已有任务时核对上次验证的版本与未完成项。并行写入分开工作区，不覆盖他人改动。配对开发时查父目录 `AGENTS.md` 和 `_cross-repo/README.md` 对应章节。单仓独立工作从实际入口、调用和测试查起，缺失的跨仓信息标为未核实。

## 分层快测梯子

- **文档和注释**核对引用和 `git diff --check`。改协作规则另跑 `node .claude/hooks/readtax.mjs`、`node .claude/hooks/harness-doctor.mjs`、`node .claude/hooks/harness.test.mjs`。
- **改代码**先复现问题，能自动验证的先补失败用例，修复后跑同一用例和相邻正常路径。优先按用户可见结果、请求参数和次数断言，保留原有保护。再跑 `pnpm contract:check`、`node --experimental-strip-types --test tests/*.mjs`、`pnpm typecheck`。按风险补验交互和受影响的其他入口。

## 前端任务

- [业务页规则和用例](src/views/srvf/AGENTS.md)按任务查阅。保留入口、选中对象和返回路径，除非目标要求改变。先查现有业务逻辑、[`@/srvf-kit`](src/srvf-kit/index.ts)、`Re*`、Pure Admin 和 Element Plus。缺示例再查[完整版索引](docs/pure-admin/14-full-version-reference-index.md)，用前核实本仓实际导出和注册。布局随任务选，缺的能力在业务侧组合。
- 沿用主题和字号，颜色用主题变量。报错用 [`bizErrorMessage(error, fallback)`](src/api/srvf-error.ts)，给出当前操作的中文说明和可行的下一步。

## 0. 依据与范围

维护者确认目标和授权。本规则优先于专题说明，归档只供追溯。字段、权限和处理逻辑核对同版后端契约、生成客户端和源码。报名、考勤按场次参与身份、打卡事件和结算结果核对，组织归属用 memberships。贡献分不作报名门槛，E4 保持关闭。登录与通知分开核验，送达另查回执。不使用 `.cursorignore`。

## 1. 业务与工程边界

- **依赖、绕闸和配置**:依赖变更及平台配置顶层字段增删由维护者执行。已有配置字段允许按范围改值。`guard.mjs` 约束依赖命令、跳过提交钩子、抑制注释、源码 `VITE_*` 硬编码兜底和平台配置字段变更。误报交维护者裁定。
- **框架**:禁启用 `asyncRoutes`、禁补 `getMenuList`、禁恢复租户菜单;mock 非契约(演示 URL/字段/角色名全不作数)。
- **红线 1~4**：前端不得发明后端字段、schema、RBAC 码和状态机。接口缺失时记录业务缺口，暂停依赖该接口的部分。
- **仓库与上游**:本业务仓由维护者公开，上游授权限制仍适用。仅从 starter 向本仓 cherry-pick，业务改动不回流。
- **详情导航**沿 `activityId` 或 `memberId` 进入详情和子任务。已有上下文时不用父级下拉框重新选人或活动。doctor 第 3 项会提示这类问题。
- **掩码回写**缺少 `*.read.sensitive` 权限时，证件号、手机、紧急联系人等可能返回掩码或 null。提交前剔除无权字段，避免覆盖真值。
- **数量上限**为 `*/options` 传入的 limit 最高 100。`permissionCodes` 等批量参数每次最多 100 项，超出分批。
- **本地后端**：`:3000` 是用户自己的进程，返回 502 或连接拒绝时不得自行启动。照常推进不依赖该进程的工作，并据实记录验证缺口。

## 2. 已确认的长期决定

- **登录**按[接入说明](docs/srvf-integration.md)分别走密码、短信或企微。取得会话后并行查本人身份与有效权限，两项通过才进入后台。不得回退到 mock。
- **鉴权改动**均须申报文件、改动及对登录态、令牌生命周期和路由守卫的影响。`src/api/user.ts`、`src/store/modules/user.ts` 可随业务 PR 申报。`src/utils/http/**`、`src/utils/auth.ts`、`src/views/login/**` 还须事先逐次取得维护者授权。申报不能代替批准。
- **演示角色名**:`admin` / `common` / `*:*:*` / `permission:btn:*` 类演示码永不作正式 RBAC 码;真码逐端点查 live 契约(有的端点仅登录态无码)。

## 3. 红区与机器闸

以 [`02-ai-rules.md` §13.1](docs/pure-admin/02-ai-rules.md) 的文件矩阵和 [`.claude/settings.json`](.claude/settings.json) 的实际规则为准。Claude Code 静态规则按 deny、ask、allow 的顺序匹配。其他客户端同样遵守矩阵，不假定它们自动执行 Claude 的钩子。框架红区由维护者变更，ask 项须维护者逐次授权，无人值守时默认无权。矩阵里未由机器强制的纪律区仍照原规则执行，包括 layout、style、mock 和基础路由。

[`.claude/hooks/`](.claude/hooks/) 保留拦截、收尾类型检查和文档预算的实现及自测。[`ci.yml`](.github/workflows/ci.yml) 运行 hooks 自测、文档预算和矩阵漂移巡检。hooks 可能失败放行，静态拒绝和临时授权仍按原流程。

## 4. 与后端协作

- 业务接口和页面任务映射看后端 `../srvf-nest-api/docs/handoff/admin-web.md`。字段、枚举和权限核对目标后端的 `/api/docs-json` 及代码，缺口记入对应的 gap-ledger。
- [契约锁](scripts/contract-digest/lock.json)记录后端来源提交和生成制品摘要。契约先合入后端 `main`，两端再同步同版生成物及对应锁，禁止手改生成客户端或修改锁值来让检查通过。`pnpm contract:check` 核对本仓参与检查的契约文件。

## 5. 验收与授权

- 交互改动从隔离环境真实入口走到结果和返回，按风险看窄屏、加载、空结果、无权、失败恢复。布局变化保留脱敏前后对比，修完复测。分开报告模拟、浏览器和联调结果。未跑的步骤写明原因。跨仓联调记录实际用到的各端提交和未提交改动，换版后重验受影响的场景。
- 开发登录查后端 `docs/handoff/admin-web.md` 的「联调测试账号」。禁止读取相邻仓库 `.env`。先核环境，未经明确授权不得改开关或实发短信、企微消息。
- 保留锁文件约束和 Husky 钩子，禁止绕过。改 `.claude/hooks/**` 保留自测，改 `guard.mjs` 或 `verify.mjs` 行为须维护者授权。[CI](.github/workflows/ci.yml)核对契约、测试、lint、类型和构建。`pnpm lint` 会写文件，随后用 `git diff --exit-code` 检查。[名单浏览器检查](.github/workflows/render-smoke.yml)由相应 PR 标签触发。
- 提交、推送和 PR 按授权范围执行。合并前确认最新提交的适用检查全绿，沿用 squash。合并、发布、部署、切流和操作生产库须维护者明确授权。

## 6. 文档索引

- `docs/pure-admin/02-ai-rules.md` —— §13.1 文件权限矩阵和相关技术边界。
- [静态路由与菜单约定](src/router/modules/AGENTS.md)按目录查阅。各级 `CLAUDE.md` 仅导入同目录的 `AGENTS.md`。
- [后台接入核对](docs/srvf-integration.md)和[三仓主线与首发验收记录](https://github.com/BA7IEE/srvf-nest-api/blob/main/docs/stage1/PROGRESS.md)分别用于核对接入行为和历史证据。
- Claude Code 可用 `/srvf-preflight` 梳理验收依据，用户要求起草交接时可用 `srvf-goal-author`。
- `docs/pure-admin/13-ai-harness.md` 说明护栏设计及复审记录。2026-06-22 的上线记录仅指密码登录。短信和企微登录也须经过与密码登录相同的会话核验。
