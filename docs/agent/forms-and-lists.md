# M2 · 从统一定义生成表单和列表

[路线图](platform-roadmap.md) · [领用定义](examples/requisition.application.json) · [持久化边界](model-and-data.md) · [生成器](../../script/definition/view.mjs) · [视图测试](../../script/definition/view.test.mjs) · [借还渲染实验](../../script/e2e/document-view.mjs)

## 交付方式

采用构建时提取可展示信息、Vue 运行时按配置渲染的方式。后端与前端可以分别部署。前端构建只依赖本仓里的视图文件，用户办理申请时无需读取仓库或调用模型。暂未支持线上热发布。

| 责任 | 文件与约束 |
|---|---|
| 业务定义 | entities 负责类型、来源、必填、默认值和范围。queries 负责过滤条件与分页。views 决定显示字段、顺序、明细控件和状态标签样式 |
| 生成与校验 | script/definition/view.mjs 按允许列表提取显示信息。写入前经过 M0、M1 校验。领用适配检查保存 BO、行 BO、列表参数、明细目录与读模型。缺少输入字段或将未知查询绑定到接口时失败 |
| 前端生成物 | plus-ui 的 src/views/erp/requisition/view.json。只存展示信息、可编辑性、必要的逻辑引用。没有物理映射、角色判定、动作处理器、SQL 或执行表达式 |
| 通用组件 | plus-ui 的 src/components/DocumentView 下，DocumentList 渲染条件、列和分页，DocumentForm 渲染表头、摘要和详情，DocumentLines 渲染多行集合，FieldInput 选择控件，model.ts 负责草稿、输入投影与校验 |
| 手写适配 | plus-ui 的 src/views/erp/requisition/index.vue 连接现有 API、权限、动作、异步结果、冲突提示和历史。RequisitionAssistant 以插槽方式编辑同一份草稿。旧的 RequisitionItems.vue 已移除 |

## 修改和验证

命令从后端根目录执行。要求同级 plus-ui，Node 24，前端和浏览器测试依赖按[基线](../../AI-BASELINE.md)准备。需要切换前端路径时，生成器最后一个参数传 UI 根目录，定义测试使用 PILOT_UI_ROOT。

```powershell
./script/definition/verify.ps1
node script/definition/view.mjs --write
node script/definition/view.mjs --check
./dev.ps1 review
node script/e2e/document-view.mjs
./dev.ps1 verify requisition -Offline
```

写入模式更新前端 view.json，不修改 OpenAPI 生成目录。review 和相关 verify 入口比较当前定义与前端产物，发现过期直接失败。两仓变更应配对交付。定义测试包括一个修改副本的实验，调整列表与表单顺序、筛选条件、明细控件和事由长度后，不改 Vue 即得到对应结果。

- **调整列或字段**。例如将 views.list.columns 里的 reason 移到 applyDate 前，或者修改 entities.request.fields.reason.label，再生成。可展示字段必须由现有接口返回。输入字段不可通过移出表单静默丢弃。
- **修改查询**。在现有查询的 filters 中选择条件，用 views.list.filters 控制出现顺序。状态枚举来自 lifecycle.states，空条件不传，重置回第一页。新增后端不支持的筛选参数时，先演进接口和查询实现。
- **收紧约束**。生成器把 maxLength、整数上下限、必填及单据行数投影到控件和保存校验。收紧用途长度的测试使用 3 字上限，4 字被拒绝，2 字通过。还需按 M1 核对存量数据、BO 与数据库。
- **扩展业务**。新增持久字段仍须完成 M1 的迁移与接口适配。新控件按通用类型增加渲染与测试。审批角色由服务端决定，客户端不解释策略，角色变化需另测允许动作与数据可见范围。

## 行为和边界

1. 列表仅展示服务端返回并且本地适配器支持的行操作。新增、查看沿用指令权限，编辑前重读详情并核对允许动作。历史按权限另取。并发查询只接纳最后一次发出的结果。
2. 新增按本地日期及定义默认值初始化。明细按配置提供新增、上移、删除。新行使用临时键保持编辑控件身份，不将临时键提交。目录选择只复制指定快照，不允许候选覆盖行 ID 或数量。
3. 旧行以原字符串 ID 保留身份，禁止换码，历史规格和单位直接显示。编辑时缺失整组明细会终止打开，避免用空集合覆盖。保存只投影可输入字段、保留行 ID 和适配器附加的预期版本。服务端复核归属、快照、权限和约束。
4. 保存失败不关闭草稿。网络失败且内容不变时复用请求号，版本冲突保留本地输入并提示重新读取。用户确认后才替换，状态已变化时重新核对编辑资格。当前冲突识别依赖已有服务端中文错误消息，尚无专用冲突码。

## 第二业务反例

[设备借还](examples/equipment-loan.application.json)使用独立的 purpose 和 devices，无物品目录、无上移按钮、无助手。实验对副本修改列顺序及用途长度，用 Vite 在内存构建同一套组件，在 Chromium 实测状态显示、19 位 ID、字段长度、数量编辑和只读详情。没有增加菜单、后端接口或测试账号。

申请设备行可以编辑，movements 只能作为时间线查询引用，balances 保持派生只读。注入伪造流水或余额不会进入保存请求。将流水挂到可替换明细会被拒绝。借出、归还动作办理及其真实数据库仍在 M0.4 的实验范围，M2 没有把第二业务作为正式产品上线。

## 验收证据与下一步

- 定义测试共 83 项，包括新增的 9 项视图测试。覆盖去除助手、字段和列变更、过滤参数、输入与目录约束、旧行长 ID、只读快照、跨业务写入边界。
- 漂移实验把生成物副本的列表列顺序反转，--check 报错，--write 后重新检查通过。没有修改实际业务数据。
- [领用浏览器用例](../../script/e2e/requisition.spec.mjs)覆盖两行互换后的物品和规格，按单号、状态组合查询与重置，冲突时保留输入 9 并在确认后重读为 6，另保留助手、审批、审计和重试用例。
- 实测 `./script/e2e/run.ps1 -UiRoot $ui -MySqlHome $mysql -RedisHome $redis -Offline -MultiBrowser -Cluster -ReusePackage`，双节点三浏览器 63/63 通过，包含 12 项领用场景。WebKit、Firefox、Chromium 各自的 MySQL 领用终态、成员和审计回查均通过。
- 交付时间未测。本阶段新增 5 个通用前端文件，调整 1 个业务页面，移除 1 个领用专用明细组件，新增 1 份生成视图。无新增业务接口、表或生产 Java 代码。角色变更成本未实测。
- M3 将动作引用、权限、历史和后端执行绑定作为主线。继续使用后端唯一执行方，避免把状态矩阵抄入渲染组件。

**本轮构建记录。** 原工作区执行 verify requisition 和 verify changed 时，系统模块出现 MapStruct 生成异常、分类等模块缺少转换器。使用同一份源码、排除已有 target 的独立目录，指定实际前端根目录运行 `./dev.ps1 verify requisition -Offline -UiRoot $ui` 和 `./dev.ps1 verify all -Offline -UiRoot $ui` 均通过。后者覆盖 changed 选择的全部五个模块、模板和前端生产构建。未修改系统模块映射规则。参照 [M1 隔离打包方式](model-and-data.md)重新打包并比对三个模型资源后，交给原仓库的浏览器脚本运行。
