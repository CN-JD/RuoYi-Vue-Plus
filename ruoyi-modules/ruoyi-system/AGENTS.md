# 系统管理业务包开发规则

适用于 serial、usergroup、category、datachange。入口和复用步骤见 [BASELINE.md](BASELINE.md)。存量系统管理功能保持原有组织方式。

- 先核对该包的 Controller、ServiceImpl、Mapper、业务测试和 plus-ui 对应页面。Java 包全小写，HTTP、权限和前端目录沿用业务名大小写。
- 普通读写复用 BaseEntity、BaseMapperPlus、QueryBuilder、MapstructUtils。特殊 SQL 仅处理锁、关联表和计数推进等业务差异。跨模块公开接口放在 ruoyi-api。
- Controller 处理参数、权限和登录身份，事务、操作范围与业务校验放到 ServiceImpl。持久化对象、输入 BO、输出 VO 分离。涉及写入时检查更新空值语义、不可写字段和审计记录。
- 用户组维护只处理操作人可见的有效成员，保留其余关系。UserGroupService.activeMemberIds 仅供内部业务解析。分类移动与祖先校验在同一锁定事务内完成。
- 数据变更日志只读。业务写入在同一事务内调用 IDataChangeService.record，显式选择字段，避免记录整份请求或用户实体。
- 维护稳定的 operationId、必填字段和可空标记。契约变更先运行 ./dev.ps1 diff 业务名，核对差异后运行 ./dev.ps1 generate 业务名。一起评审后端 openapi/system 快照和 plus-ui 对应 generated 目录。禁止手改生成物或哈希，冲突时按 [OpenAPI 客户端说明](../../script/openapi/README.md) 处理。
- 手写适配逻辑放在生成目录外的 index.ts 和 types.ts，核对页面和菜单权限。使用 ./dev.ps1 verify 业务名 快速回归，交付前用 ./dev.ps1 verify all 验证四个模块。
- 修改四个试点的登录、菜单、接口、页面或 SQL 时，更新 [Playwright 回归](../../script/e2e/README.md)，交付前执行 ./dev.ps1 verify all -WithE2E。测试使用隔离的 MySQL 和 Redis，通过登录页获取会话，禁止接入日常业务库或直接注入令牌。
- 权限变更同步维护 script/e2e/roles.sql 与 permissions.spec.mjs，通过 ./dev.ps1 verify permissions 核对角色、菜单、按钮、接口结果、成员范围与审计差异。角色样本只用于临时库。保持正常离页无 SSE 告警，禁止关闭推送或屏蔽连接故障来通过回归。
- 浏览器兼容性与多节点相关改动分别使用 verify browsers 与 verify cluster，完整组合验证运行 ./dev.ps1 verify all -WithMatrix。测试数据按引擎隔离，保留真实跨节点消息、断流后的自动重连和重复消息断言。
- 迁移脚本按版本追加。新增表或字段时同步验证业务测试建库与生成器测试建库。报告用到的数据库和未验证的范围。
