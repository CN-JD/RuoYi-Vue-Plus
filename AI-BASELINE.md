# AI Agent 开发基线 v1.2.0

本版基于 RuoYi-Vue-Plus 与 plus-ui 6.1.0。目标是让开发者和 AI Agent 能在同一套业务边界、接口契约和回归用例下协作。适用范围为四个系统管理试点及其生成、验证工具。当前规范版本由[模块登记表](script/baseline/modules.json)和前端 .ai-baseline-version 配对检查。已发布的 v1.0.0 仍可通过两端同名标签 `ai-agent-baseline-v1.0.0` 复现。

## 会话与交付

从后端根目录运行 `./dev.ps1 context` 恢复双仓状态，运行 `./dev.ps1 doctor` 核对环境。按[自动化指南](docs/agent/automation.md)执行影响分析、自动审查和双仓 CI。重要决策见[架构记录](docs/agent/decisions.md)。

## 专项 Skills

先读[工程规范](docs/agent/standards.md)。跨任务使用[总入口](.codex/skills/ruoyi-plus-ai-coding/SKILL.md)，单项工作按下表进入。示例从后端根目录执行。模块接入见[操作清单](docs/agent/onboarding.md)，多人协作见[双仓流程](docs/agent/collaboration.md)。

| 任务 | Skill | 验证示例 |
| --- | --- | --- |
| [项目导航](.codex/skills/ruoyi-navigator/SKILL.md) | `$ruoyi-navigator` | `./dev.ps1 context` |
| [需求分析](.codex/skills/ruoyi-requirement/SKILL.md) | `$ruoyi-requirement` | `./dev.ps1 impact` |
| [独立审查](.codex/skills/ruoyi-review/SKILL.md) | `$ruoyi-review` | `./dev.ps1 review` |
| [回归故障定位](.codex/skills/ruoyi-debug/SKILL.md) | `$ruoyi-debug` | `./dev.ps1 doctor` |
| [业务模块接入](.codex/skills/ruoyi-module/SKILL.md) | `$ruoyi-module` | `./dev.ps1 verify gen` |
| [数据库迁移](.codex/skills/ruoyi-sql/SKILL.md) | `$ruoyi-sql` | `./dev.ps1 verify all -WithMatrix` |
| [后端业务边界](.codex/skills/ruoyi-java/SKILL.md) | `$ruoyi-java` | `./dev.ps1 verify dataChange` |
| [接口契约同步](.codex/skills/ruoyi-api/SKILL.md) | `$ruoyi-api` | `./dev.ps1 verify api` |
| [前端页面维护](.codex/skills/ruoyi-vue/SKILL.md) | `$ruoyi-vue` | `./dev.ps1 verify userGroup -WithE2E` |
| [角色与数据权限](.codex/skills/ruoyi-permissions/SKILL.md) | `$ruoyi-permissions` | `./dev.ps1 verify permissions` |
| [完整回归](.codex/skills/ruoyi-regression/SKILL.md) | `$ruoyi-regression` | `./dev.ps1 verify all -WithMatrix` |
| [双仓并行协作](.codex/skills/ruoyi-team/SKILL.md) | `$ruoyi-team` | `./dev.ps1 verify baseline` |

## 从这里开始

| 你的任务 | 先读 | 交付时检查 |
| --- | --- | --- |
| 理解项目约定 | [项目规则](AGENTS.md)、[系统模块规则](ruoyi-modules/ruoyi-system/AGENTS.md)、前端根目录 AGENTS.md | 两个仓库的改动范围、已有实现和测试 |
| 开发或维护业务包 | [业务参考与命令](ruoyi-modules/ruoyi-system/BASELINE.md) | 业务规则、权限、事务、增量 SQL 和回归测试 |
| 变更接口或前端模型 | [OpenAPI 客户端](script/openapi/README.md) | 快照、哈希、前端生成物及手写适配层 |
| 部署或回退 | [MySQL 部署说明](script/sql/update/README-foundation.md) | 已执行版本、菜单 ID、角色授权、流水号计数和审计历史 |
| 验证权限或跨节点行为 | [浏览器验收指南](script/e2e/README.md) | 动态菜单、数据范围、节点归属、消息接收及数据库回查 |
| 核对 v1.2.0 | [本版验收记录](docs/agent/acceptance-v1.2.md) | 自动规则、影响分析、双仓 CI 和四试点矩阵 |
| 核对 v1.1.0 | [历史验收记录](docs/agent/acceptance-v1.1.md)、[任务单](docs/agent/task.md) | 覆盖范围、协作边界和复验结果 |
| 定位第一版变更 | [版本清单与验收记录](BASELINE-V1.md) | 两个仓库的标签、提交和验证范围 |

## 在新工作区复现

Windows 下准备 PowerShell 7.4+、JDK 21、Node.js 24 和前端 package.json 指定的 pnpm。以下命令从后端根目录执行，假定两个仓库同级且前端名为 plus-ui。其他布局可给 dev.ps1 传入 `-UiRoot`。首次安装和 Maven 依赖解析需要网络，缓存齐全后可给 dev.ps1 加 `-Offline`。

```powershell
./dev.ps1 team status
./dev.ps1 verify baseline
pnpm --dir ../plus-ui install --frozen-lockfile
pnpm --dir ../plus-ui build
./dev.ps1 verify all
```

前两条用于核对两端提交、工作区及规范版本。首次构建会生成未入库的 auto-imports.d.ts 和 components.d.ts。常规验证采用 H2，包含 Java 业务和模板测试、OpenAPI 检查、生成器测试、Vue 类型检查和生产构建。

完整回归另需 MySQL 8、Redis、Playwright。把示例目录换成本机安装目录，测试脚本会新建临时实例。没有标准安装路径的 Edge 时，安装浏览器的命令需额外列出 chromium。

```powershell
npm ci --prefix script/e2e
node script/e2e/node_modules/@playwright/test/cli.js install firefox webkit
$env:PILOT_MYSQL_HOME = 'D:\tools\mysql-8.4'
$env:PILOT_REDIS_HOME = 'D:\tools\redis'
./dev.ps1 verify all -WithMatrix
```

## 一次业务改动如何交付

1. 在两个仓库运行 `git status --short`，记录已有改动。先从业务页面、API 适配层和 Java 包确认规则，再选对应试点。流水号参考并发和独立事务，用户组参考多对多及可见范围，分类参考树形约束，变更日志参考审计。
2. 在业务包中实现规则，按需维护公开接口、权限与测试。新增数据库变更按版本追加。表结构生成的骨架先放临时目录，合并时保留定制业务逻辑。
3. 契约有变化时先执行 `./dev.ps1 diff serial`，将 serial 换成目标业务名。有漂移时返回非零。评审后执行 `./dev.ps1 generate serial`。检查后端 openapi/system 和前端 src/api/system 中的对应目录。验收前不要用生成命令自动消除未评审的差异。
4. 日常运行 `./dev.ps1 verify changed`。它依据两个工作区相对 HEAD 的差异选择范围，已提交的历史变化可通过 -BaseRef 和 -UiBaseRef 指定双仓起点，或全量验证。按需追加 verify gen、verify permissions、verify browsers 或 verify cluster。
5. 发布基线时执行完整组合验收。按路径分别检查暂存内容和 `git diff --cached --check`，记录两端提交、迁移顺序、执行结果与未覆盖项。构建目录、登录态、临时数据库、浏览器报告和本机配置留在本地。

## 版本维护

两端使用同一个版本号，版本清单记录配套提交。后续变更使用新提交和新标签，避免移动已发布的标签。Git 标签只固定代码与脚本。数据库回退必须单独评估，尤其要保护已发序号、成员关系和审计记录。
