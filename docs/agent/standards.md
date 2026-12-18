# AI Agent 工程规范 v1.2.0

适用范围为系统试点、plus-ui 配套页面和工程工具。存量模块延续原目录约定。先读两端 AGENTS.md，定位相近代码和调用方，再按[任务索引](../../AI-BASELINE.md)选择专项 Skill。

## 业务分包与 Java

业务名用小驼峰，Java 包用全小写，模型名用大驼峰。表名与模型名允许和业务名不同，例如 serial、SerialRule、sys_serial_rule。依赖顺序为 Controller → Service 接口 → 实现 → Mapper。Controller 处理输入校验、授权与响应。实体映射数据库，BO 仅接收允许写入或查询的字段，VO 只返回允许展示的数据。

核实同包、ruoyi-common 和目标模块已有依赖后再新增辅助方法。优先复用 BaseMapperPlus、MapstructUtils、PageQuery 和 R。对字段未传、显式空值、空集合分别定义更新行为。禁止将已发序号和周期状态交给前端修改。

## 数据库与事务

按[部署指南](../../script/sql/update/README-foundation.md)检查旧数据、约束、排序规则、索引和菜单 ID。已发布 SQL 保持原样，新增脚本追加到登记表。MySQL 脚本使用 UTF-8，客户端显式指定 utf8mb4，迁移后回读中文菜单和业务名称。说明前置检查、执行顺序、受影响行及失败处置。涉及历史记录和已发序号时优先前向修复。

写入在 Service 明确事务边界和异常回滚规则。流水号取号使用独立事务，预览不得消费号码。分类移动在同一锁定事务里检查目标与祖先。业务变更和审计同事务提交，显式选择记录字段。用两个并发调用及失败回滚验证锁语义，涉及数据库差异时复核 MySQL。

## API 与页面

稳定维护 operationId、路径、HTTP 方法、参数位置、返回包装、分页、可空性和枚举。先运行 diff，再评审并生成。快照、哈希、generated 下的 api.ts 和 types.ts 成组更新。保护机制报冲突时按[生成说明](../../script/openapi/README.md)核对来源。

Vue 页面使用手写 index.ts 和 types.ts 承接适配。长整型标识符避免强制转为 number。检查新增、编辑、查询重置、取消和失败恢复。树形选择排除自身及后代，服务端重复校验。只读日志页面不提供写入口。

## 权限与审计

菜单组件、按钮权限、Controller 注解和角色 SQL 逐项核对。区分页面可见、操作授权和记录可见。以用户组为例，修改仅处理操作者可见的有效成员，保留范围外关系。同步验证普通角色、组合角色、拒绝操作及审计字段；日志和验收附件不保存令牌、密码或完整用户对象。

## 测试与交付

| 改动风险 | 至少验证 | 证据 |
| --- | --- | --- |
| 文档、认领、登记 | verify baseline | 版本、文件、脚本测试 |
| 业务或模板 | verify 业务名、verify gen | Surefire 报告、生成代码编译 |
| 契约或页面 | verify api、verify e2e | 请求断言、类型、真实登录交互 |
| 角色和数据 | verify permissions | 菜单、按钮、接口、成员和审计结果 |
| 基线发布 | verify all -WithMatrix | 生产构建、三浏览器、双节点和断流重连 |

命令前加 ./dev.ps1。verify changed 默认检查双仓工作区，提交或合并后用 -BaseRef 和 -UiBaseRef 指定起点。详见[自动化指南](automation.md)。记录运行环境、通过数、跳过或失败项和复现命令。按[协作流程](collaboration.md)限定 Git 范围。提交说明写明业务目的、配套提交及迁移影响，生成物与其来源一起评审。
