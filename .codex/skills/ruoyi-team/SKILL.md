---
name: ruoyi-team
description: 多个 Agent 分工、文件认领、工作树交接或提交范围检查时使用。
---

# 双仓并行协作

1. 阅读[专项参考](../../../docs/agent/collaboration.md)和[工程规范](../../../docs/agent/standards.md)，确认当前任务涉及的仓库和文件。
2. 先运行 ./dev.ps1 team list 和 ./dev.ps1 team conflicts，交接时先用 ./dev.ps1 team handoff -Task 任务名 核对漂移。再运行 ./dev.ps1 team status，划分文件与共享入口负责人。独立任务优先使用配对 worktree。
3. 按协作指南执行 start 和 check。人工核对两端 diff 后执行 review，有提交授权时按路径暂存并执行 staged。发生漂移先与负责人合并，结束后 finish。
4. 从后端根目录执行 `./dev.ps1 verify baseline`。示例中的业务名按目标替换。报告两端变更、验证结果和未覆盖项。
