---
name: ruoyi-navigator
description: 接手项目、恢复中断任务、定位模块与双仓改动时使用，核对实际工作区。
---

# 项目导航

1. 从后端根目录执行 `./dev.ps1 context`，参照[自动化指南](../../../docs/agent/automation.md)核对输入。
2. 从 repos 区分已提交、暂存、未暂存和新文件，检查 tasks 的起点和认领范围。按 modules 从页面、适配层、契约追踪到 Controller 和 Service。
3. 列出配套 SHA、现有改动和冲突。根据 impact.skills 读取专项 Skill，若任务文件已变化，先核对差异再继续。
4. 交接时按[任务单](../../../docs/agent/task.md)区分已验证事实和推断。
