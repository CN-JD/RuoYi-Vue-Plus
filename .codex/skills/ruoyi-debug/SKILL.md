---
name: ruoyi-debug
description: 定位构建、接口漂移、登录、权限或 SSE 回归故障时使用，按层复现。
---

# 回归故障定位

1. 从后端根目录执行 `./dev.ps1 doctor`，参照[自动化指南](../../../docs/agent/automation.md)核对输入。
2. 从失败层保留最小复现、实际与预期结果。对照两端 SHA 和版本，先排除工具缺失，再检查 Surefire、契约 diff 或 Playwright 报告。
3. 用独立失败用例验证根因，再运行相关业务和联动验证，不得屏蔽告警、修改受保护哈希或降低断言。
4. 交接时按[任务单](../../../docs/agent/task.md)区分已验证事实和推断。
