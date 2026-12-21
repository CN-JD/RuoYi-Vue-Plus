---
name: ruoyi-document
description: 新增 ERP 主从表单据或修改明细保存、生成模板时使用，验证整单一致性。
---

# 主从单据

先从 004 迁移核对主键、外键、行号唯一性和索引。用 DocumentTemplates 配对主从表，运行 `./dev.ps1 verify gen`。仅接收业务字段，服务端填充单号、人员、部门和物品快照。写入前校验重复行、数量和行归属。重排、删除和新增必须与表头、历史在同一事务内。用非法明细验证整单无残留。

参照[单据基线](../../../docs/agent/erp.md)，执行 `./dev.ps1 verify requisition`，交付时列出测试环境、失败路径与数据库断言。
