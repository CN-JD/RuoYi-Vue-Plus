# ${name} 单据

主表 ${header.tableName}，明细 ${detail.tableName}，归属列 ${foreignKey}。
按实际需求裁剪字段，补充查询、审批权限、事务实现与差量明细。通过 OpenAPI 生成客户端。
交付前验证并发版本竞争、重复请求、越权明细和失败回滚。模板只写入预览目录。
