# 项目指令

## 已有能力复用

- 新增工具类或通用辅助方法前，必须检索同模块、`ruoyi-common` 和已有依赖中的同类能力；满足业务语义且当前模块可用时直接复用，不添加无业务语义的包装。
- 检索流程、后端语义核对与交付自检见 `.codex/skills/ruoyi-plus-ai-coding/SKILL.md` 及其适用 reference。

## AI Agent 开发基线

- 四个试点先读 [基线入口](AI-BASELINE.md) 和 [系统模块约定](ruoyi-modules/ruoyi-system/AGENTS.md)。改动 plus-ui 时同时核对前端 AGENTS.md。存量模块沿用所在目录的约定。
- 开始和交付时分别检查两个仓库的 Git 状态。区分已有改动与本次变更，按路径暂存。前后端契约、迁移和测试按同一版本交付。
- 按改动范围选择 dev.ps1 验证命令。交付说明列出实际执行的命令、结果及未验证项，未跑的检查不能算作通过。

## v1.2.0 工作流

新会话先运行 `./dev.ps1 context`，从 repos、tasks 和 impact 核对双仓状态、已认领文件与推荐技能。环境异常使用 doctor。交付前运行 review 和 verify changed，按浏览器建议补测。检查已提交变更时传入两仓各自的基准，详见[自动化指南](docs/agent/automation.md)。

按[专项 Skills 索引](AI-BASELINE.md#专项-skills)选择任务，遵守[工程规范](docs/agent/standards.md)。并行改动按[双仓流程](docs/agent/collaboration.md)分配文件。先执行 `./dev.ps1 team status`，使用 `./dev.ps1 verify baseline` 检查配套版本和登记表。新模块按[接入清单](docs/agent/onboarding.md)登记，保留各模块独立业务断言。
