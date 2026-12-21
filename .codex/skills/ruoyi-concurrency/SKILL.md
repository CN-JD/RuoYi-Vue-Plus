---
name: ruoyi-concurrency
description: 修改单据版本控制、并发审批或事务边界时使用，验证多节点竞争结果。
---

# 单据并发

在 RequisitionMapper 核对更新条件中的主键、版本和原状态，并检查受影响行数。在主表竞争成功后更新明细。用独立事务同时提交同版本不同请求号，断言仅一次成功。运行 `./dev.ps1 verify all -WithMatrix`，核对两编辑页的冲突提示与最终数量，禁止自动覆盖新数据。

参照[单据基线](../../../docs/agent/erp.md)，执行 `./dev.ps1 verify requisition`，交付时列出测试环境、失败路径与数据库断言。
