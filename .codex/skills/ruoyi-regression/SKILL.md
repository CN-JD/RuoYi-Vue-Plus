---
name: ruoyi-regression
description: 执行五试点回归或定位真实登录、多浏览器、SSE 跨节点故障时使用。
---

# 完整回归

1. 阅读[专项参考](../../../script/e2e/README.md)和[工程规范](../../../docs/agent/standards.md)，确认当前任务涉及的仓库和文件。
2. 检查隔离 MySQL、Redis、浏览器及工具版本。按失败层查看 Surefire、OpenAPI 报告、Playwright trace，先复跑单层。
3. 对照 cluster.spec.mjs 确认发布节点、接收节点、断流、重连及重复消息。记录各引擎通过数、跳过项和未测环境。
4. 核对 requisition.spec.mjs 的同键跨节点重放、两个页面编辑冲突、状态流转和 MySQL 终态。检查跳过及重试计数。
5. 从后端根目录执行 `./dev.ps1 verify all -WithMatrix`。示例中的业务名按目标替换。报告两端变更、验证结果和未覆盖项。
