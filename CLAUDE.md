# Claude Code 协作入口

协作规则见 [AGENTS.md](AGENTS.md)，接线和版本见[后台接入核对](docs/srvf-integration.md)。权限规则见 [settings.json](.claude/settings.json)，遇到权限提示时按本轮授权和仓库边界处理。

需要快速理清验收依据时，可用 `/srvf-preflight`。用户要求起草交接时，可用 `srvf-goal-author`。两个入口都可以按任务取用。
