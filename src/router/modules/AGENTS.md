# src/router/modules — local rules (loaded on demand)

Static route modules. New SRVF business routes live here as `srvf-*.ts` (see existing `srvf.ts`).
See the root `AGENTS.md` and `docs/pure-admin/02-ai-rules.md` for routing rules. This file only restates the local gotchas.

## Do

- Add business routes as new `srvf-*.ts` modules (✅ in 02-ai-rules.md §13.1).
- Use `meta.auths` with real permission codes for new SRVF routes. Keep page-level checks and empty states. The existing `SrvfUsers` route is the sole `meta.roles` exception.
- Route `name` MUST equal the page's `defineOptions({ name })` (§13.3.6).
- Order with `meta.rank`; set `meta.icon` / `meta.title` (Chinese — i18n is disabled, §13.3.7).

## Don't

- Keep routes static. `asyncRoutes` and `getMenuList` stay disabled by design. See the root `AGENTS.md` §3 for router-core permissions.
- `home.ts` / `error.ts` / `remaining.ts` are 🟡 纪律区 (no static gate): edit only to **append** an absolute-static route, never touch existing entries (02-ai-rules.md §13.1).
- ⛔ Restore `tenantManagementRouter` (must stay hidden).
