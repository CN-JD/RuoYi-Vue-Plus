---
name: ruoyi-idempotency
description: 修改业务请求号、重放策略或网络重试时使用，验证丢失响应后无重复写入。
---

# 业务幂等

从页面追踪 Idempotency-Key 到 DocumentRequests。明确操作者、操作、目标和请求内容。先校验访问权，同键同内容返回原结果，同键异参拒绝。检查唯一约束和事务，模拟回滚后重试。使用双节点并发和响应丢失验证单号、历史、明细与结果只产生一次。

参照[单据基线](../../../docs/agent/erp.md)，执行 `./dev.ps1 verify requisition`，交付时列出测试环境、失败路径与数据库断言。
