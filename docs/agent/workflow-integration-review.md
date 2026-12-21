# M3.1 现有工作流与动态业务平台整合评审

2026-12-19 · 蓝图 0.8 · 评审结论已确定，集成尚未实施。范围为本项目使用的 Warm-Flow 2.1.1、配套 plus-ui 和本地 IBPS 3 源码。M6 已交付的两张单继续按原规则运行。

## 1. 决策

**保留 Warm-Flow 作为审批执行引擎，保留 DocumentView 作为业务表单运行时。先让同一张物品领用单从原有待办进入并完成办理，再用借还证明审批结束后还能独立履约。** 继续使用现有流程设计、实例、待办、已办、抄送、流程图与办理记录。LiteFlow 继续编排服务内部步骤。ERP 保留业务数据、授权约束、数量、幂等、单据历史与事务。引擎能否承担新单的正式审批以 M3.2、M3.3 实测为准。

M6.1 生成优化暂停。当前两张单都是本地动作，均未生成 Warm-Flow 实例。M6 的双节点测试验证了单据行为，不能证明工作流集成。现在生成更多同类代码会固化两个审批入口。

| 候选 | 能解决的问题 | 剩余成本和判断 |
|---|---|---|
| 继续本地状态机并同步待办 | 保留简单路径 | 需自行维护任务归属、转交、撤回、已办、流程图和一致性。排除双写，只保留历史单原执行方式和无审批业务 |
| 启用引擎自带表单服务 | 已有表单元数据和发布接口 | 项目缺完整接入，现有主从持久化、权限、归档和审批后事务仍需适配。当前不引入第二份表单定义 |
| Warm-Flow + 原有单据运行时 | 复用现存审批中心与 M0–M6 业务能力 | 新增任务与单据关联、办理上下文、事务协调、发布校验。选为第一条验证路线 |
| 迁移 IBPS 或替换流程引擎 | 可重新选择流程表达与表单体系 | 需要迁移实例、人员、菜单、历史和运行契约。暂未证明存在必须换引擎才能解决的缺口 |

## 2. 当前项目实际链路

下文路径以各仓库为根。W 指 [ruoyi-workflow 的 Java 目录](../../ruoyi-modules/ruoyi-workflow/src/main/java/org/dromara/workflow)，U 指 [plus-ui/src](../../../plus-ui/src)。以当前工作区实际代码为准。

| 环节 | 证据和实际行为 | 对整合的影响 |
|---|---|---|
| 装配 | [根 POM](../../pom.xml) 固定 2.1.1，[管理端](../../ruoyi-admin/pom.xml) 同时装配 workflow 与 ERP。[应用配置](../../ruoyi-admin/src/main/resources/application.yml) 开启引擎、设计器和定时能力，LiteFlow 跟随工作流开关 | 先在既有部署内验证事务边界，不拆服务。开关关闭时，已绑定流程的写动作明确拒绝，不能自动退回本地批准 |
| 表单入口 | U/views/workflow/processDefinition/index.vue:294–301 的 Y 禁用。前端提交 `014bedd`（2025-09-26）明确说明“禁止选择动态表单(无此功能)”。U/views/workflow/task/taskWaiting.vue:183、taskFinish.vue:202 传递 formCustom、formPath。[routerJump](../../../plus-ui/src/api/workflow/workflowCommon/index.ts) 只按路径携带业务、实例、任务 ID 和类型跳转 | 开启单选框无法补齐渲染、绑定和权限。先沿用已注册路径进入统一办理页，保留请假等存量页面 |
| 待办读取 | W/mapper/FlwTaskMapper.java:41–45 从定义取 formCustom，路径优先任务再回落定义。已办查询取历史任务字段。W/service/impl/FlwTaskServiceImpl.java:491 读取任务并校验查看范围，再查实例、定义和节点扩展 | 存在路径继承机制。任务可读、单据可读和允许办理分别判断。已办不能依赖活跃任务仍存在 |
| 表单和按钮 | W/service/impl/FlwNodeExtServiceImpl.java:73、200 处理按钮及扩展参数。U/views/workflow/leave/leaveEdit.vue 使用 ApprovalButton、ApprovalRecord、SubmitVerify。U/components/Process/submitVerify.vue:382–539 直接发起完成、退回、加减签、转办和委派 | 可复用交互和流程记录。拆出提交回调，绑定单据必须经过业务命令。仅在 submitCallback 后另存业务会产生两次提交 |
| 启动与重提 | W/liteflow/start/StartPrepareRequestComponent.java:47 仅按 businessId 查已有实例。StartPrepareInstanceComponent 校验已发布定义。StartExecuteComponent:42–61 以 flowCode 启动，要求首环节仅一项任务。StartResumeComponent:38–47 校验状态并返回首个既有任务 | 首节点固定为一项申请人任务。不能默认支持首步并行。重提只接受预期申请人节点，不能盲选多任务中的第一条 |
| 办理与退回 | W/liteflow/complete/CompletePrepareComponent、CompleteExecuteComponent 组装办理命令。FlwTaskServiceImpl.backProcess 指向申请人时设 BACK，退到中间节点保持 WAITING。FlwInstanceServiceImpl.cancelProcessApply 调用 revoke，TaskOpExecuteComponent 有委派、转办、加减签 | 接入必须区分退回位置、撤回、终止和否决。转办不转移业务所有权。先不对两种业务开放未验证的高级动作 |
| 服务接口 | [WorkflowService](../../ruoyi-api/src/main/java/org/dromara/workflow/api/WorkflowService.java) 提供启动、完成、查状态等。W/service/impl/WorkflowServiceImpl:164 的 startCompleteTask 在事务中启动并完成申请人任务，只返回 boolean。退回、撤回位于模块内部服务 | 复用内部操作，增加能返回实例、定义、任务及业务结果的窄接口。ERP 不导入引擎实体、Mapper 或实现类 |
| 回调与终态 | W/listener/WorkflowGlobalListener:178–205、302，返回申请人、任务生成和实例结束会产生不同事件。FlowProcessEventHandler 的 ProcessEvent 有实例信息，ProcessTaskEvent 描述后继任务。W/service/impl/TestLeaveServiceImpl:229 依据 demo 前缀更新请假状态 | 后继 taskId 不能当成本次完成的 taskId。FINISH 单独不足以表达业务同意。禁止复制 demo 前缀分支。WorkflowSideEffectListener 使用普通事件监听，通知是否晚于事务提交须验证 |

### 依赖能力与限制

核对本地 Maven 解析的 warm-flow-core 和 warm-flow-mybatis-plus-core **2.1.1**，通过 JDK 的 jar 和 javap 检查类及方法体，未以其他版本文档推断行为。

- FormService 有保存、发布、取消发布、复制、按编码读取等接口。Form 有编码、版本、内容和路径。Definition、Node 有表单属性。ORM 的 FlowForm 映射 `flow_form`。本仓 [初始化脚本](../../script/sql/ry_workflow.sql) 在定义、节点、任务和历史任务保存表单标志及路径，在 script/sql 中未检出 flow_form 建表。无法由此推出外部数据库一定缺表，也未验证插件能独立交付本项目要求的复杂表单。
- NodeType 和策略包含串行、并行、包容网关及服务节点。CooperateType 有委派、转交、加减签等语义。项目有候选人、消息、定时和事件等待能力。类和入口存在不代表具体会签阈值、并行退回、跨节点抢办已满足业务。不得把一项任务通过等同于全部通过。
- StartCommand 使用 flowCode。InsServiceImpl.start 调用 FlowExecution.loadStart，后者按 DefService.getPublishByFlowCode 解析。实例和任务持有 definitionId，已有执行路径会按 ID 取定义。[SQL](../../script/sql/ry_workflow.sql) 还有 def_json，不能仅凭该字段承诺旧实例可在删改定义后恢复。已被引用的引擎定义必须保留、不可原地改写。

## 3. IBPS 的实际做法及取舍

本地参考根目录 `D:/love/project/WorkSpace/YaChuangERP/YCProject`。前端 ibps3-ui 提交 6ff951a3，下列 UI 路径相对 ibps-admin-ui/src/business/platform。后端 ibps3 提交 3de9bbb1，B 指 ibps-bpmn-root/modules/bpmn-biz/src/main/java/com/lc/ibps/bpmn/service/impl，P 指 ibps-provider-root/modules/provider-bpmn/src/main/java/com/lc/ibps/bpmn/provider。只读核对源码，未启动 IBPS。

| 实现位置 | 确认的行为 | 平台取舍 |
|---|---|---|
| UI bpmn/setting/bpmn-setting/settings/form-setting.vue:20 | 配置在线表单、嵌入 URL、外部框架、无表单 | 首期只接受注册的业务视图和存量页面。暂缓外部表单和脚本执行 |
| B/BpmFormServiceImpl.java:303、648–702 | 优先取节点表单，再取流程级表单，有父流程等回落逻辑。在线表单路径中存在按 formKey 取主定义再取内容 | 采用节点覆盖与流程默认。回落只在同一已发布包内进行。显式引用缺失报错，不能悄悄改读最新主版本 |
| P/BpmTaskProvider.java:521–584 | 以流程键、节点、可选父流程、当前用户、表单来源与键解析权限，返回 buttons、formModel、boData、permissions | 借鉴一次请求获取办理所需数据。分开不可变的视图与每次动态计算的用户权限 |
| UI bpmn/form/index.vue:523–562、form/formrender/dynamic-form/dynamic-form.vue:380、764、1130 | 解析在线表单内容、权限、按钮与意见，按规则控制字段 | 用 DocumentView 和受限规则表达显示、必填、只读和子表操作。保留审批意见独立输入。服务端重新校验每个变更 |
| P/BpmTaskProvider.java:1013、1020 和 B/BpmTaskActionServiceImpl.java:143 | 设置表单选项、数据处理模式，正常办理路径校验任务动作权限 | 学习任务、表单和命令共用上下文。不推断其所有路径都逐字段鉴权。ERP 明细归属、快照和流水必须走已有领域服务 |

关键差距在于**任务能否定位一张有版本、有业务数据、有节点权限且可以安全提交的表单**。IBPS 的实现提供了可对照的调用链，无需搬入 Vue 2 运行时或复制它的整套服务结构。

## 4. 建议的最小契约

以下是后续实施设计，不是已部署 API 或迁移。先重开 M0 的绑定契约、M1 的实例关联、M2 的任务表单与 M4 的发布校验，再以同一条领用链路联调。保留已有的 [统一定义](examples/requisition.application.json) 和 [借还定义](../../ruoyi-modules/ruoyi-erp/src/main/resources/models/loan.application.json) 作为旧版基线。

```mermaid
flowchart LR
    A[业务列表] --> C[统一办理页]
    B[原有待办和已办] --> C
    C --> D[按任务与单据解析办理上下文]
    D --> E[DocumentView 与审批组件]
    E --> F[单一办理命令]
    F --> G[业务事务协调]
    G --> H[审批端口]
    H --> I[工作流模块和 LiteFlow]
    I --> J[Warm-Flow]
    G --> K[领域服务和单据审计]
```

**配置只有一个权威来源。** 流程设计器维护审批拓扑、分支、人员选择和任务流转。业务定义维护输入、约束、业务结果和领域动作。绑定文件只关联逻辑节点、视图、权限策略和结果，不再声明第二张审批流转图。原有本地审批的 from/to 在新版本改为审批结果投影，不允许本地状态机和引擎同时推进审批。

下例仅示意新增绑定，不直接写入现有 0.2 格式。申请、审批节点编码以未来实际发布图为准。

```json
{
  "approval": {
    "binding": "departmentReview",
    "defaultView": "detail",
    "nodes": {
      "apply": { "view": "form", "policy": "ownerCorrection" },
      "review": { "view": "detail", "policy": "reviewOther" }
    },
    "outcomes": {
      "accepted": "APPROVED",
      "returnedToApplicant": "REJECTED",
      "withdrawn": "DRAFT"
    }
  }
}
```

- **关联。** 在已有单据定义版本之外，保存不可变发布清单和每轮审批关联。清单包含业务类型、定义版本、视图与策略摘要、逻辑流程名、物理 flowCode、环境 definitionId、流程图摘要和节点映射。跨环境用逻辑键及摘要，部署时解析真实 ID。关联含 documentType、documentId、round、engineBusinessId、instanceId、releaseId。流程业务键用平台生成的唯一短 ID，符合 flow_instance.business_id 的 40 字符限制。按引擎与实例、业务键、单据与轮次分别唯一。主行锁与当前关联约束同单仅一轮活跃。不要拿不同表的裸主键共享查询空间。
- **读取。** 从待办携 taskId，从已办携历史任务或实例标识，从业务详情携单据标识。服务端反查关联、定义、当前或历史节点及授权。返回业务版本、任务标识、视图引用、经过字段过滤的单据、可见明细、可写字段、行操作、动作和意见约束。已办与抄送只读。若显示办理当时的值，必须在办理时保存对应版本快照或可回放差异；只有当前值时标注“当前单据”，不可用最新表单伪装历史。
- **权限。** 办理资格取菜单/API 权限、现行数据范围、实际任务可办人、领域约束和已绑定节点策略的交集。查看范围单独计算。动态隐藏和只读只能缩小权限，未知节点、策略缺失或归档不匹配时禁止写入。只读字段不接收回传覆盖，保留行 ID 仅作归属校验。隐藏且必填但无服务端来源的配置阻断发布。审批时主从只读，仅接收审批输入。借出、归还不借用审批意见字段。
- **模块边界。** 在 ruoyi-api 定义查询与命令端口，复用已有 WorkflowService 的适用方法。工作流模块实现按任务读取、发起或恢复、办理、退回和撤回。ERP 提供按应用标识注册的领域处理器。协调层只依赖端口，不能让两个业务模块相互注入实现。所有入口识别受管实例后进入同一协调路径，包含原通用任务 API 和业务侧按钮。旧请假等未绑定实例走原链。不增加按业务名分支的网关、监听器或渲染器。
- **人员。** 领域策略唯一计算审批资格，工作流适配将其投影为任务候选人，提交时复核。成员变动需刷新分配，空候选人阻断并给出处理提示。审批组资格不因转办自动获得。领用现有管理员例外要显式决定是否参与任务分配，未分配者不能直接审批，禁止自审始终生效。

### 候选人和任务归属

W/listener/WorkflowGlobalListener.java 的 processTaskPermission 按办理结果和节点编码取指定人员，通过与退回的变量清理时机不同。W/service/impl/FlwTaskServiceImpl.java 的 checkTaskReadAccess 还覆盖发起人、抄送和监控角色。能从任务页面查看流程不构成审批资格。

试点在提交、重提和转交前按当前有效成员重算候选人，办理时再次校验实际任务归属。举例，甲提交给乙，乙退回后调离部门，甲再次提交时仅丙具备资格。验收须核对乙不再收到新待办、旧链接不可办理、丙能办理、乙的旧意见仍可按历史权限查阅。无人可办时提交事务整体失败，不创建无人负责的任务。已在途任务失去全部候选人时，保留历史并走受审计的重新分配，不自动同意。

### 事务、事件与版本

1. 页面只交动作、任务标识、单据预期版本、受限输入和 Idempotency-Key。操作人来自会话。服务端解析流程编码、目标节点、变量和受让人。新增版本的幂等内容覆盖任务、实例、轮次和业务版本，区分同一人连续两次同名办理。重放先判身份与原请求归属，成功回执可在任务已结束时重取。
2. 同库优先。幂等占位 → 锁单据和当前关联 → 复核版本、任务存活、授权和明细 → 调用工作流 → 读取真实结果 → 单一写入方更新业务投影、历史、审计和回执 → 提交。启动前先建立业务键关联，避免同步事件先到。明确检查失败返回值并抛错回滚。引擎、LiteFlow、动态数据源和监听器是否同线程、同事务须用故障注入证明。
3. 同步命令和监听器不能都改同一张单。首期以协调命令为唯一业务写入方，回调只做核对。通知移到提交后，可靠投递要求高时使用事务消息表及去重。定时、管理员干预、异步结束等非命令路径先限制在试点以外，无法限制则阻断上线。跨事务时重开 M1/M3，使用可恢复的处理中状态、事件去重和对账补偿，禁止无确认的双写。
4. 引擎保留节点审批轨迹，ERP 保留业务动作与数据差异。按实例、历史任务和命令关联，意见只采集一次。中间节点通过仍在审批中。结束需结合明确的终点与办理结果，区分同意、取消、终止、异常。未知结果进入核对流程，绝不能映射为批准。
5. **先解决旧草稿首次提交。** 若不同发布包使用同一 flowCode，V1 草稿在 V2 发布后才首次提交会面临错绑。首选给不同流程图版本分配不同物理编码，保持被引用图可用，业务清单确定编码。图未变可共享同一不可变流程版本。启动后核对 definitionId 和摘要，不符回滚。验证设计器复制、发布和停用是否兼容该策略，不能满足时评估按定义 ID 启动的受支持接口。禁止直接写引擎表。
6. M4 先校验节点覆盖、办理人、视图输入、意见、终点、绑定和旧档，再预部署所有节点，最后按修订号切换新建指针。回退只改变新单。原本地 V1/V2 无关联的历史单和在途单仍由其原执行方完成，不补造待办。新绑定版本若缺实例或引擎不可用，报错并对账，不回落本地审批。禁止删除仍被草稿、在途或历史引用的定义。

## 5. 两张单如何办理

| 场景 | 物品领用 | 办公设备借还 |
|---|---|---|
| 草稿 | 本人填写事由、日期、物品及数量，保留物品快照和行序 | 本人填写用途、设备代码和件数，保留行归属与代码约束 |
| 提交 | 进入申请人任务后提交，分配同部门有效 ERP_APPROVER，排除本人 | 同样的启动端口，候选为有效 LOAN_REVIEWER，排除本人 |
| 审核 | 待办与业务列表打开同一只读主从视图。批准意见按绑定版本，驳回原因必填 | 审批只读主从，按版本校验意见。审批人没有交接权，除非另具保管资格 |
| 退回、重提 | 退回申请人投影 REJECTED，撤回投影 DRAFT。已有实例的草稿作废需同步结束流程，不能遗留任务 | 退回草稿投影 DRAFT。保留原单未提供撤回、作废的边界。存在申请人任务时原实例重提 |
| 最终同意 | APPROVED 结束，沿用审批人与审批时间，无出库 | APPROVED 表示待借出，审批结束时借出数为零 |
| 后续履约 | 无 | LOAN_CUSTODIAN 整单借出进入 ISSUED。按行多次登记归还，整单剩余决定 PARTIAL 或 CLOSED。沿用主行锁、流水和回执。不为每次归还反复启动审批 |

若撤回后引擎不保留可恢复的申请人任务，必须明确结束旧轮并新建下一轮，保留历史关系。退回中间节点不开放申请人编辑。保管员的待交接清单先用业务列表；如需统一工作台，聚合已有工作项，不能伪造审批任务。

## 6. 实施顺序和验收

**M3.2 先做隔离技术验证。** 使用原登录、实际工作流模块、真实 MySQL 和现有待办页。选领用一个新绑定版本，先验证流程启动、退回重提、版本选择与事务，再补完整交互。禁止在业务端和任务端各实现一遍批准。

| 必测情形 | 放行条件 |
|---|---|
| 提交与待办 | 重复提交仅一实例，一项申请人任务已完成。审批人在原待办中看到相同单号并打开正确版本，待办之外不再新建审批中心 |
| 权限与写入 | 同人自审、非候选人、跨部门、失效组、跨单明细、越权字段均拒绝。已办和抄送无写权限。两入口执行相同校验 |
| 退回与重提 | 驳回原因必填，退到申请人才能编辑。重新提交无孤立任务。撤回与批准竞争只有一个获胜。草稿作废后无活动审批 |
| 多级与并行反例 | 加一中间审批，首人通过不能完成业务。并行分支结束一个仍在审批，退到中间节点不可编辑。未通过前仅允许已验证的单级模板 |
| 故障与重放 | 在引擎启动后、任务完成后、ERP 审计落库前分别抛错，回查实例、任务、历史、单据、幂等均无半提交。两节点重试同一请求不重复办理和通知 |
| 版本与回退 | V1 草稿在 V2 发布后提交、V1 在途继续办、回退后 V2 在途继续办、历史按原版本查看，新单走回退指针。验证两个流程图版本，不能只换按钮文字 |
| 异常终止 | 在审批期间模拟人工终止和重复事件，冻结该轮办理并记录原因。领用不能转已批准，借还不能借出。对已借出单据收到的迟到事件只核对原轮次，不清空流水、不反转履约状态 |
| 运维 | 引擎关闭、指针错配、缺归档、候选人清空、任务旁路办理、实例删除或人工终止有明确阻断或恢复方案。存量请假正常 |

**M3.3 再接第二业务。** 复用同一办理页、审批端口、授权与发布机制。验证两行 5+1 件，首行 2+3 后仍待还 1，末行归清才关闭。复测超还、重放、并发及切版。验收时统计新增业务代码与共享修改，通用层不得出现设备、领用或具体用户组分支。

**重开条件。** 如果引擎不能可靠锁定版本、无法让受管任务统一授权、无法实现一致提交或可恢复补偿，停止推广，先判断属于项目封装、部署配置还是引擎本身。只有最后一种才对其他引擎重放同一组用例。两张单验收后再复评 M6.1，暂不扩展 AI、拖拽设计器或新流程编辑器。

## 7. 本轮证据边界

在隔离源码副本运行以下命令，工作流 6 个测试类、19 项通过，覆盖定义、图扩展、事件等待、实例进度、事件服务和定时示例。它们没有运行上述跨模块集成场景。

```powershell
./mvnw.cmd -o -pl ruoyi-modules/ruoyi-workflow -am test '-Dtest=org.dromara.workflow.**.*Test' '-Dsurefire.failIfNoSpecifiedTests=false'
git -C ../plus-ui show 014bedd -- src/views/workflow/processDefinition/index.vue
```

核验引擎时以本机 2.1.1 依赖为准。下面的 $core 和 $orm 分别是对应 JAR 路径。

```powershell
javap -classpath $core org.dromara.warm.flow.core.service.FormService org.dromara.warm.flow.core.workflow.command.StartCommand
javap -classpath $core -p -c org.dromara.warm.flow.core.service.impl.FlowExecution
javap -classpath $orm -v org.dromara.warm.flow.orm.entity.FlowForm
```

工程复核通过 `./dev.ps1 review` 和 `./dev.ps1 verify changed -Offline`，含基线 16 项、系统及 ERP 39 项、模板 1 项、OpenAPI 12 项、前端类型和生产构建。工作流模块的 19 项为另行执行。

本轮只改路线和评审文档，未更改表结构、业务执行方、权限、流程定义、历史实例或发布指针。未运行 IBPS 或在生产环境操作。
