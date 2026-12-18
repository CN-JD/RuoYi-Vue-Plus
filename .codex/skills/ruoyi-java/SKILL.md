---
name: ruoyi-java
description: 修改业务包、Mapper 查询、BO 可写字段或 Service 事务时使用，验证持久化行为。
---

# 后端业务边界

1. 阅读[专项参考](../../../.codex/skills/ruoyi-plus-ai-coding/references/backend.md)和[工程规范](../../../docs/agent/standards.md)，确认当前任务涉及的仓库和文件。
2. 从目标 Controller 顺查 Service、Mapper 到 SQL。对照 SerialRuleBo 的字段白名单和 DataChangeController 的只读限制，搜索已有 common 能力。
3. 按操作区分输入、响应和持久化字段。对照 FeatureDatabaseTest 补成功、拒绝及回滚断言。锁和审计一起检查。
4. 从后端根目录执行 `./dev.ps1 verify dataChange`。示例中的业务名按目标替换。报告两端变更、验证结果和未覆盖项。
