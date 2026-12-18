# 双仓与多 Agent 协作

## 任务交接

协调人维护[任务与分级评审记录](task.md)，先执行 `./dev.ps1 team status`，记录两个根目录、分支、HEAD 和已有改动。约定任务名、允许写入的文件、接口样例、验证命令、依赖与负责人。用户未授权时不提交、不推送。分工示例见下表。

| 负责人 | 写入范围 | 交接条件 |
| --- | --- | --- |
| 模块开发 | Java 业务包、业务测试、追加迁移 | 给出行为、权限和回滚验证 |
| 契约维护 | 登记表、OpenAPI 快照、两端生成文件 | 先评审 diff，再统一生成，交付 operationId 和类型变化 |
| 页面开发 | Vue 和手写适配层 | 等契约确认后联调，给出角色与页面行为 |
| 验收与集成 | 角色夹具、浏览器用例、公共命令 | 合并后运行完整矩阵，核对两端提交 |

同一文件只分给一个写入者。不同任务优先建成对 worktree。下列示例从后端根目录执行，分支名和空目录按任务替换。

```powershell
git worktree add -b agent/tree ../task-tree/RuoYi-Vue-Plus HEAD
git -C ../plus-ui worktree add -b agent/tree ../task-tree/plus-ui HEAD
```

新工作区按[基线入口](../../AI-BASELINE.md)准备依赖。不同 worktree 有独立索引和本地认领记录，合并时仍需检查共享文件。相同工作区的生成、构建和暂存由协调人串行执行，避免共用 target、dist 和 Git 索引互相影响。

## 恢复任务和跨工作树检查

```powershell
./dev.ps1 team list
./dev.ps1 team handoff -Task guide
./dev.ps1 team conflicts
```

list 列出本工作树的任务。handoff 用于已认领任务，比较初始与当前文件、两端 HEAD、评审后的漂移，输出 JSON，不写入文件或转移所有权。stale 非空时须重新审查，drift 非空时先核对分支和提交。交接风险、待办和验收结果仍按任务单填写。

conflicts 遍历本后端仓库的本地 worktree，按忽略大小写的逻辑路径检查重复认领，发现冲突返回非零。合并前协调相同文件的负责人。独立 clone、其他机器和未认领文件不在检查范围。

## 同一工作区的文件认领

以下示例演示一项已授权的双仓文档任务。使用真实相对路径和准确大小写，列出每个预期新增、修改或删除的文件。移动文件列出新旧路径。使用自定义前端目录时，每条命令传相同的 -UiRoot。

```powershell
./dev.ps1 team start -Task guide -Paths backend/AGENTS.md,ui/AGENTS.md
./dev.ps1 team check -Task guide
# 通过检查后编辑。评审改动并检查新文件的完整内容。
git diff -- AGENTS.md
git -C ../plus-ui diff -- AGENTS.md
./dev.ps1 verify baseline
./dev.ps1 team review -Task guide
# 仅在需要提交且已获授权时暂存
git add -- AGENTS.md
git -C ../plus-ui add -- AGENTS.md
./dev.ps1 team staged -Task guide
# 检查暂存差异，按授权提交两端并记录提交号，最后释放认领
./dev.ps1 team finish -Task guide
```

- start 拒绝已有修改、忽略文件、链接及重复认领。两端 Git 目录下的 ai-tasks 保存任务记录与独占文件。失败先检查任务归属，无需清理业务文件。
- check 用于动笔前或 review 后、暂存前比对内容和 HEAD。review 由负责人确认当前内容后执行一次。首次编辑至 review 之间的同文件混写需要人工检查，工具无法判断作者。
- staged 在两个提交之前运行。它检查两端 HEAD 和分支、评审时的 SHA-256、完整暂存范围、未暂存差异和 git diff --cached --check。一个任务只允许暂存其已评审且实际变更的文件。未参与的工作区修改可保留。
- 出现冲突先停写，保留双方 diff，联系负责人整合。finish 只释放任务记录和认领，允许提交后或放弃任务时使用。已有修改留在原处。禁止用全量暂存、重置或清空工作区绕过检查。
- 认领是自愿使用的本地协议，不约束直接写文件的外部程序。版本标记用于识别配套规范，交付还需写明两个实际提交、SQL 顺序、验证报告与剩余风险。
