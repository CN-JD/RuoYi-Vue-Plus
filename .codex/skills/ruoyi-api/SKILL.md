---
name: ruoyi-api
description: 处理 OpenAPI 漂移、生成 TypeScript 客户端或排查生成物冲突时使用。
---

# 接口契约同步

1. 阅读[专项参考](../../../script/openapi/README.md)和[工程规范](../../../docs/agent/standards.md)，确认当前任务涉及的仓库和文件。
2. 先运行 ./dev.ps1 diff serial，读 target/openapi-report 中的差异和 sync.test.mjs 请求断言。区分导出失败、接口变化与文件冲突。
3. 评审 operationId、可空字段、枚举和长整数。获得变更授权后运行 ./dev.ps1 generate serial，检查两端差异。遇到 CONFLICT 保留现场，禁止重写哈希。
4. 从后端根目录执行 `./dev.ps1 verify api`。示例中的业务名按目标替换。报告两端变更、验证结果和未覆盖项。
