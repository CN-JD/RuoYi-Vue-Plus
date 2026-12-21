# ERP 单据开发

遵守[单据基线](../../docs/agent/erp.md)。按业务包隔离，通过系统 API 访问基础能力。操作者由会话构造，禁止从请求绑定身份、状态或单号。更新动作先约束版本和权限，再保存明细。历史、审计和幂等结果在同一事务提交。

新增动作同步修改枚举、接口权限、菜单、OpenAPI、前端和回归。先运行 `./dev.ps1 verify requisition`，再运行 `./dev.ps1 verify all -WithMatrix`。
