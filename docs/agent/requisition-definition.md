# M0.2 · 物品领用最小统一业务定义

[定义 JSON](examples/requisition.application.json) · [M0.1 行为与证据](requisition-behavior-map.md) · [路线图](platform-roadmap.md) · [现有接口](../../openapi/erp/requisition/openapi.json)

目标是让同一份定义回答谁在什么状态下能读写哪些数据、写入后发生什么、页面如何展示。M0.2 建立样例，[M1 模型与数据](model-and-data.md)接入主从表读写，[M2 表单与列表](forms-and-lists.md)接入页面渲染，审批执行继续沿用原生服务。单命令复验与受保护字段约束见 [M0.3 校验实验](definition-validation.md)。

## 1. 读取顺序与规则归属

[M0.4 反例](equipment-loan-review.md)后统一格式升级为 0.2。已有领用动作继续使用固定目标或 $same。其他业务的非创建动作可用 to.byOutcome 将服务结果映射到目标状态。申请定义、单据和预览版本不随格式调整递增。

| M0.1 | 从 JSON 哪里读 | 消费方式 |
|---|---|---|
| F01–F04、F09 | `application.root → entities.request.fields` | 字段键是稳定标识，label 仅展示。source 决定值的来源。initial 只初始化页面，capture 固化创建时的身份。allowedActions 每次按当前人计算，不持久化 |
| F05–F08 | `request.collections.items → entities.line` 和 `queries.supplies` | 父键从所属单据取得。集合约束作用于整次提交。行键标识同一行，uniqueBy 约束单内业务重复，二者分开 |
| F10、A01–A07 | `lifecycle.inputs / actions / states` | 动作键关联权限、接口、输入、来源状态、条件、结果及赋值。create 无来源状态，$same 保留原状态，set 缺省保留原值，显式 null 清空。没有出边的状态自然终止 |
| R01–R03 | `queries / access / execution` | 查询按 permission 检查，写按动作键检查，均拼接 permissionPrefix。角色是运行时条件，all、any、not 分别表示全部、任一、取反。visible 只决定数据范围，不能授予操作权限 |
| V01–V04 | `views` 引用查询、字段、集合和动作键 | 列表在分页计数前应用范围。详情绑定 document 和 items，历史单独授权。编辑重读详情并检查 edit。弹窗优先按动作选，其次按输入选。成功刷新，冲突重读 |
| V05 | `extensions.assistant` | 仅新增且同时具备所列权限并通过开放检查才显示。按 revision 丢弃过期结果，采纳只改本地草稿。移除扩展仍可手填、保存、审批 |
| N01–N06 | `execution / audit` | 输入投影、权限、并发、事务和记录按下节执行。页面不另写状态矩阵，历史不承担字段差异查询 |

**三个版本各自独立。** application.definitionVersion 标识应用定义的一次修订，单据 version 用于并发控制，助手 revision 只关联本次预览。外层 formatVersion 标识 JSON 表达格式。现有单据未保存定义版本，不能据此还原历史表单。

## 2. 用 E01 走一次保存和审批

甲登录后选择打印纸和签字笔。save 的 aggregateInputs 只取主表与集合中 source 为 input 的字段，按集合名嵌套。新增请求体示例为

```json
{
  "applyDate": "2026-12-19",
  "reason": "培训",
  "items": [
    { "itemCode": "P001", "quantity": 2 },
    { "itemCode": "P002", "quantity": 12 }
  ]
}
```

1. **绑定输入。** 控制器从会话构造操作者，检查接口权限并校验 BO。现有单据 ID 走路径，version 是必传的正整数预期值。保留行回传本单正 ID 和原代码，沿用旧快照。新行省略 ID，由服务查目录并复制同名 snapshot 字段。省略的旧行删除，按数组顺序从 1 重排行号。系统字段不可由输入赋值，未知字段如何响应见 G01。
2. **授权与去重。** 已有单据先查 visible，批准、驳回还按 checkGuardBeforeReplay 检查 reviewOther。每次独立操作使用新的 Idempotency-Key。操作码由 operationPrefix 拼动作键，请求号取该头。先锁幂等记录，比对目标 ID（新增用 0）和绑定入参。同键异参失败，命中成功记录返回首次回执，不用当前版本覆盖旧结果。
3. **首次执行。** 新增由服务生成 ID、独立取号并初始化版本。已有单据锁表头后同时检查来源状态与 guard，按 ID、旧状态、预期版本更新，必须恰好命中一行。guard 缺省仅用于新增。可用按钮按权限、可见性、状态和角色计算，执行仍复核并校验动作输入。
4. **提交事务。** 一次成功动作写一个新版本、一条历史和一份回执。字段审计按单号和行 ID 区分差异，可能为零至多条。任一环节失败整体回滚，已独立分配的单号允许跳号。
5. **继续办理。** 甲拿到草稿 v1 后对同一 ID 提交 `{"version":1}`。乙有批准权且符合审批条件，发送 `{"version":2}`。结果为已批准 v3。两次流转分别使用新键，提交失败不撤销已保存草稿。若批准后原键原参重放提交，回执仍为待审批 v2，最新状态从详情读取。

## 3. 原生绑定和扩展边界

以下名称是样例中的逻辑引用，尚无动态注册或加载机制。operation 对应 OpenAPI 的 operationId，路由、HTTP 方法与响应包装继续由接口契约维护。

| 引用 | 当前实现与职责 |
|---|---|
| session.current、access | [控制器](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/controller/RequisitionController.java)读取登录身份和权限。[服务][service]解析有效用户组、部门与可见范围 |
| erp.officeSupplies | [服务][service]的 supplies 委托 OfficeSupplyCatalog 检查分类并提供候选。目录内容留在提供方，页面和定义都不维护物品清单 |
| erp.requisition.save、erp.requisition.transition | [服务][service]的 save、transition 共用 execute，负责取号、锁、明细替换和历史。byInput 在本例复用处理入口，具体动作仍由动作键区分 |
| erp.documentRequests、system.changeRecorder | [DocumentRequests.execute](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/support/DocumentRequests.java)负责幂等和回执。[服务][service]调用 changes.record 记录字段差异。锁与 SQL 实现留在原生层 |

保留字段、集合、查询、策略、动作、视图和执行引用这些通用概念。ERP_LY、ERP_APPROVER、目录分类和状态名都属于本应用。第二业务可以让批准状态继续流转。若相同输入需要不同执行逻辑，优先验证按动作绑定处理器，避免为区分服务复制输入。多次归还涉及独立记录和累计数量约束，留给 M0.4 验证，当前样例未声称支持。

## 4. M0.2 阶段对照验收与交接

以下是 M0.2 时点的推演。最新的 G02 实测结果与已接入的字段约束见 [M1 验收记录](model-and-data.md)。

| 场景 | 应从定义推得的结果 | 仍需原生测试证明 |
|---|---|---|
| E01 正常批准 | 如上，终态无写动作 | 同号、两行、三条历史、三份回执和批准差异 |
| E02 驳回重提 | 空白意见失败。驳回 v3 后编辑仍为驳回 v4，重提 v5。也可直接重提 | 失败不增版本，原意见保留 |
| E03 撤回作废 | 撤回清空提交时间，草稿可作废，作废后不能提交 | 保留原单和时间字段变化 |
| E04 访问拒绝 | 普通审批人看不到他人草稿，跨部门不能审，管理员也不能自审。仅有审计范围不能写 | 接口权限组合、拒绝后无写入 |
| E05 重试争用 | 同键同参复用回执，异参拒绝。异键同版本编辑或撤回与批准争用最多一次成功 | 50 次重试仅一单，锁与条件更新生效 |
| E06 审计失败 | 业务数据与回执回滚，原键可重试，取号不回滚 | 五张表无残留及重试结果 |

**本次证据。** 一次性静态核对通过，8 个 OpenAPI 数据结构的字段集合、13 个 operationId 和对应控制器权限、7 个动作的来源与目标状态、视图与审计字段引用相符。另用 12 组静态断言检查可见性和可用动作，覆盖本人、管理员自审、单项审批权、跨部门、无有效组、审计员及终态，均通过。表中场景为设计推演，已有运行证据见 [M0.1](requisition-behavior-map.md)。未运行定义驱动的业务流程。

**未关闭的缺口。** G01 输入边界和未知字段，G02 目录失效与换码，G03 权限组合、无部门及时间字段，G04 定义版本绑定和回退，G05 库存、发放与借还。M0.3 已验证申请人来源改为 input 会被独立约束拒绝，实际 HTTP 输入仍需另测。

**交付度量。** 需求至预览、预览至验收用时均未测。新增业务手写文件、生成文件、共享模块改动均为 0。静态推演中，收紧用途长度仅改 request.fields.reason.maxLength，须评估存量长文本再次保存。只改变批准角色应改 approve.guard，保留驳回逻辑，并复查新角色的 visible 范围及待审单。当前原生实现不会随 JSON 自动更新，两项变更均未实测。

[service]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/service/impl/RequisitionServiceImpl.java
