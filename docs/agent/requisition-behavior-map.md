# M0.1 · 物品领用业务行为与统一业务定义对照表

[返回平台蓝图](platform-roadmap.md) · [单据基线](erp.md) · [接口快照][api] · [数据库迁移][sql]

**结论**　用一张有序主从单据、五个状态、七个写动作和按对象计算的权限描述现有领用。保存与提交分开，批准即结束。定义可以描述谁在什么条件下能做什么、需要什么输入、成功有什么可见结果。会话、目录、锁、取号、幂等和审计交给受控实现。关闭助手后整个流程仍成立。

本表以双仓 6.X-AI 工作区为准，后端基准 835a50e65，前端基准 6b6f6d2。领用代码含未提交内容，仅检出上述提交无法复现。表中的英文路径是 M0.2 候选语义，尚未冻结为 Schema。编号用于从定义追溯到需求和测试。

## 1. 一张单据如何验收

准备现有迁移中的 ERP_LY、ERP_SUPPLY/OFFICE 和有效 ERP_APPROVER 组。申请人甲与审批人乙属同一有效部门，乙在审批组，丙是另一部门审批人，丁仅有审计及必要读权限。每人同时具备场景所需接口权限。各分支从指定版本的独立样本出发。

| 场景 | 用户操作与前置条件 | 页面与服务期望 | 数据断言 | 现有证据 |
|---|---|---|---|---|
| E01 正常批准 | 甲填日期、培训、P001×2 和 P002×12，保存后提交，乙批准 | 草稿 v1 → 待审 v2 → 已批准 v3，最终无写动作 | 同一单号，1 个表头、2 行明细、3 条历史、3 个成功回执，存在 APPROVED 状态审计 | B1、[MySQL 回查][mysql]，并见 T8 |
| E02 驳回重提 | 甲提交至 v2，乙先填空白意见，再填“补充用途”驳回，甲编辑后重提 | 空白拒绝；驳回 v3 → 已驳回 v4 → 待审 v5。也允许跳过编辑直接重提 | 空白不产生新版本；驳回意见进历史，编辑不清除驳回记录 | T5、B2 |
| E03 撤回与作废 | 甲撤回待审单，再作废，尝试提交 | 撤回到草稿，作废后不能再提交 | 撤回清空提交时间，作废保留原单，失败不增版本 | T5、B3；时间字段见 [Mapper][header] |
| E04 访问拒绝 | 乙读甲的草稿，丙审批甲的待审单，甲自审，丁查看 | 前三项拒绝。丁可读草稿，仅持审计权不能写 | 拒绝不改变原状态。需要逐表核对失败副作用时见 G03 | T4、T5、B4 |
| E05 重试与争用 | 同键创建 50 次；两个页面用同版本改量；待审单同时撤回和批准 | 创建得到同一回执；异键同版本只有一次成功，失败方刷新 | 同键只生成 1 单、2 行、1 条历史；争用只增一个版本 | T6、T8、T9、B3、B4 |
| E06 事务失败 | 令审计写入失败，再恢复并原键重试 | 首次失败，重试成功，不要求流水号连续 | 首次表头、明细、历史、回执、变更记录均无残留。空库样例重试得到 LY0000002 | T7 |

证据中的 T 为现有 Java 测试，B 为现有浏览器场景，见第 7 节。代码引用表示实现依据，不能推断每个边界都已单独测试。G 为后续要补的断言或待决策项。

## 2. 字段、数据来源与写入语义

表头映射至 erp_requisition，明细映射至 erp_requisition_item。字段名沿用接口，表名和 SQL 放在持久化绑定中。定义版本与单据并发版本分别管理。

| ID | 现有业务行为 | 建议声明一次的定义内容 | 原生实现与核对点 | 验收依据 |
|---|---|---|---|---|
| F01 | 新建前没有单号，保存才分配 | identity.id、identity.documentNo 只读，编号规则引用 ERP_LY | [execute][service] 生成长 ID、独立取号；初始规则 LY 加 7 位，单号唯一 | T6、T7、B2 |
| F02 | 申请人和部门来自登录会话 | applicantId、applicantName、deptId 标为创建时系统赋值，禁止客户端写 | [actor][controller] 取用户 ID、登录用户名及部门 ID，缺部门记 0。名称是当时用户名 | T4、G01 |
| F03 | 申请日期可改，新增默认浏览器本地当天 | applyDate 为必填日期，默认值仅在页面初始化 | [保存入参][save] 要求日期非空，当前无过去或未来日期限制 | B2、G01 |
| F04 | 事由必填，页面去首尾空白 | reason 为非空白文本，最长 200 | 表单 trim；HTTP 校验 NotBlank 和 Size。服务没有承诺所有来源都自动 trim | [保存入参][save]、G01 |
| F05 | 一张单含 1 至 100 行，按提交顺序展示，物品代码不重复 | items 为有序集合；行键 id，业务唯一键 itemCode，提交语义为完整替换 | [saveRows][service] 按序赋 lineNo，从 1 开始；[SQL][sql] 约束父键及单内行号唯一。单内物品去重由服务负责 | T3、B2 |
| F06 | 新行只填物品和数量，旧行还须传原行 ID | items[].itemCode 必填，quantity 整数 1 至 1000000，id 有值须为正且归属本单 | [明细入参][line] 约束绑定值；旧行代码不可变，换物品应删旧增新 | T3、G01、G02 |
| F07 | 选物品后带出分类、名称、规格、单位 | catalog 引用可用物品；categoryCode、itemName、specification、unit 为新行只读快照 | [supplies][service] 检查 ERP_SUPPLY/OFFICE 存在才返回 P001 打印纸 80g/包、P002 黑色签字笔/支、P003 蓝色文件夹/个。新增重新查目录，保留行复用旧值 | B1、B2、G02 |
| F08 | 省略旧行即删除，改序、改量保留原 ID | items.update 声明全量提交、保留行身份、允许排序和删除 | [明细 Mapper][items] 先暂移受影响行号再写目标序号，避免冲突。勿把临时负行号暴露给页面 | T3、B2 |
| F09 | 状态、版本、提交和审批信息只读 | status、version、submitTime、approveBy、approveTime 由动作产生；allowedActions 按请求计算 | [表头更新][header] 保存状态和时间；[view][service] 计算可用按钮。create_time、update_time 属数据库维护字段 | T5、T8、G03 |
| F10 | 修改和状态动作带当前版本；意见按动作约束 | 新增省略 version，编辑与流转为正整数。opinion 最长 200，仅驳回要求非空白 | [动作入参][decision]、[transition][service]。通用动作入参允许可选意见，现有页面只在驳回弹窗录入 | T5、B2、G01 |

**边界**　当前三种目录物品不重复时，新建最多三行。100 行是集合约束，不能据此生成 100 个虚构选项。保留旧行只核对原行归属和代码。现有提交动作也不会重新逐行检查目录，目录失效后是否阻断提交见 G02。

## 3. 动作与状态

接口基址为 `/erp/requisition`。权限统一前缀为 `erp:requisition:`，动作键的小写形式是相应写权限后缀。除创建外，执行前均需通过对象可见性、操作者关系、原状态和版本检查。每次实际成功写入递增一次版本，重放不递增。

| ID / 动作 | 接口 | 来源 → 目标 | 角色与额外输入 | 原生副作用或拒绝断言 | 依据 |
|---|---|---|---|---|---|
| A01 add | POST 根路径 | 无 → DRAFT | 有新增权的当前用户，提交 F03–F07 | 原子保存表头及明细，v1；传入非空版本拒绝 | T6、T7、G01 |
| A02 edit | PUT /{id} | DRAFT 或 REJECTED → 保持原状态 | 本人，完整保存输入 | 重算行差异；待审不能编辑。即使按钮显示“保存草稿”，已驳回不会变回草稿 | T3、T5 |
| A03 submit | POST /{id}/submit | DRAFT 或 REJECTED → PENDING | 本人 | 记录当前提交时间，重提覆盖旧时间；不重新保存明细 | T5、B2 |
| A04 withdraw | POST /{id}/withdraw | PENDING → DRAFT | 本人 | 清空 submitTime，与批准争用只能一方成功 | T9、B2 |
| A05 approve | POST /{id}/approve | PENDING → APPROVED | 满足 R03 且非本人 | 写 approveBy、approveTime。批准终止，无库存或消息副作用 | T8、B1 |
| A06 reject | POST /{id}/reject | PENDING → REJECTED | 满足 R03 且非本人，必须填写原因 | 意见、驳回人与时间进历史；不写批准字段，保留当次提交时间 | T5、B2 |
| A07 void | POST /{id}/void | DRAFT 或 REJECTED → VOIDED | 本人 | 终态保留数据；无物理删单动作 | T5、B3、G03 |

M0.2 可把以上动作建成一组 actions，包含来源、目标或保持原状态、权限、操作者关系、输入约束、实现引用。创建是集合操作，不能要求先读已有单据。终态由没有可用出边体现。按钮可见性与执行检查应共享规则来源。当前由[动作枚举][action]和[领域服务][service]共同裁决，样例阶段仅做对照，避免两套状态机并行写入。

## 4. 权限、查询与页面

| ID | 可声明的能力 | 当前执行规则 | 正反例或证据 |
|---|---|---|---|
| R01 | access 接口权限 | [控制器][controller] 分别校验 list、query、history 及七项写权限。audit 扩展可见范围，不能单独替代接口权限 | B4 审计员仅能查看；G03 补接口权限组合 |
| R02 | visibility 单据可见范围 | 本人的所有状态。合格普通审批人另可读同部门非草稿，包含驳回和终态。管理员、持 audit 者可跨范围读。列表先筛选再计数分页，详情和历史复核 | T4、T5、B4。详情不可见与不存在返回同一提示 |
| R03 | reviewer 审批角色解析 | 普通审批人有 approve 或 reject、部门 ID 大于 0、是 ERP_APPROVER 有效成员且部门与单据相同；执行时另需具体动作权限。管理员可跨部门，仍禁自审 | T4 组停用和缺部门、T5 跨部门与自审；G03 管理员及单项权限 |
| V01 | views.list | GET /list，list 权限。keyword 去首尾空白后按单号 LIKE 匹配，status 精确匹配。页码从 1 开始，默认 10 条，上限 100，按 ID 倒序。展示单号、申请人、日期、事由、状态、操作 | [page][header]、[接口][api]、B2。按事由检索不在当前契约内 |
| V02 | views.form | GET /supplies 需 list。新增默认一行空物品、数量 1；可新增、上移、删除。编辑先 GET /{id}，需 query，重查 allowedActions 中的 edit。编辑加载目录也需 list | B2、B4。页面所需读权限多于直接调用写接口的权限 |
| V03 | views.detail 与 history | GET /{id} 返回 document 和按行号排列的 items。查看模式有 history 权限才另取 GET /{id}/history。时间线按版本升序显示操作人、动作、目标状态、意见和时间 | B1、B2、B4、[历史查询][header] |
| V04 | views.actions | 新增单独查 add；行按钮依服务端 allowedActions；除编辑外先确认，驳回输入原因。成功刷新列表，版本冲突要求重读，提交失败保留已存草稿 | B2、B3、B4。按钮不代替后端校验 |
| V05 | optional.assistant | 仅新增时可选。GET /assistant/enabled 与 POST /assistant/preview 都要求 list 和 add 及助手开放范围。预览不属于七个写动作，采纳只修改本地表单 | T1、T2、B1。助手故障不应成为手填前置条件 |

前端对照路径从同级 plus-ui 根目录起算。[M2](forms-and-lists.md) 后 V01–V04 对应 `src/views/erp/requisition/index.vue`、`view.json` 和 `src/components/DocumentView/`，V05 对应领用目录的 `RequisitionAssistant.vue`。请求号管理在 `src/api/erp/requisition/index.ts`。页面与接口使用长 ID 时避免转为 JS number。

## 5. 必须保持的执行约束

| ID | 定义只需声明 | 原生执行边界 | 可执行断言 |
|---|---|---|---|
| N01 | 身份来源与输入白名单 | 会话构造 Operator，HTTP 使用保存、明细、动作三类 BO，服务端填入系统字段。BO 未声明字段与明确拒绝未知字段是两种行为 | T1 只证明预览拒绝未知字段，正式保存另见 G01 |
| N02 | 写动作要求 Idempotency-Key | [DocumentRequests][requests] 要求 16–64 位小写字母、数字、下划线或短横线。操作者、操作码、请求号共同唯一；摘要覆盖目标 ID 及绑定参数。同键异参拒绝 | T6 同键 50 个成功调用仅一份结果，异键 50 个不同单号 |
| N03 | 重放返回首次成功回执 | 已有对象先校验访问和审批资格，再进入去重。成功回执含 id、documentNo、version、status。客户端相同内容网络失败复用原键，刷新丢失内存键时先查单 | T8 批准后重放旧提交仍得首次提交回执，详情为 APPROVED；B3 |
| N04 | 更新需匹配版本与来源状态 | 先锁请求行，再锁已有表头。按 ID、预期版本和旧状态更新且只能命中 1 行。状态已改变和版本冲突都可能拒绝 | T8、T9、B4。并发编辑、编辑与提交、撤回与批准分别只成功一次 |
| N05 | 业务事务及独立编号策略 | 单次 save 或 transition 的表头、明细、历史、字段审计、回执一起提交或回滚。取号独立，可跳号。保存与提交是两个事务 | T7、E06。失败释放请求占位；已保存的草稿不会因下一次提交失败而回滚 |
| N06 | 流转历史与变更审计分开 | erp_document_history 对类型、单据 ID、版本唯一。sys_data_change 按模块 requisition 与单号记录差异。候选字段为状态、日期、事由和 item.行ID 对应的行号、代码、数量。相同值跳过 | T3、T7、B1。一次写入有一条历史，字段差异记录可为零条或多条，不能用其数量推断版本 |

注意历史边界：现有快照保留行的分类、名称、规格和单位，流转历史没有保存每一版本的完整表单。不能承诺依靠这些表重建任意旧版本。

## 6. 缺口与后续验证

| ID | 分类 | 具体问题与下一步 | 归属 |
|---|---|---|---|
| G01 | 待补测试 | 经 HTTP 送入空白事由、201 字、空明细、101 行、数量 0 或 1000001、新增带版本、编辑无版本。各自拒绝且不落库。伪造申请人、状态、单号应无法改变系统值，是否统一拒绝未知字段需单独决策 | M0.2 标记输入来源，M3 补接口断言 |
| G02 | 已有语义待补测，产品策略待定 | 建单后目录失效，保留行快照仍可读，新增失效物品失败；用同一行 ID 换代码失败。提交是否重新验证目录、是否允许相同物品分批领用需另行确认 | M1、M3。样例保持现状 |
| G03 | 待补测试 | 单独授予 approve 或 reject、管理员自审、无 history、REJECTED 作废、撤回和驳回后的时间字段、拒绝前后五张表差异。无部门申请人可以提交，普通审批人无法处理，是否前置拦截待定 | M3 权限与异常路径 |
| G04 | 尚未实现 | 应用定义版本与在途实例绑定、旧表单完整版本回读、迁移及发布回退。当前 version 只解决单据并发 | M1、M4 |
| G05 | 当前边界外 | 多级会签、仓库发放、库存扣减、通知及借用归还均不能从当前状态图推导 | 蓝图 S05、M0.4 反例 |

## 7. 证据索引与交接

[Java 测试][tests]使用数据库夹具直接调用服务。它不能代替 HTTP Bean Validation、登录权限和浏览器行为测试。

| 标记 | 测试方法或脚本场景 |
|---|---|
| T1 | previewRejectsUnknownFieldsEvenWithLenientMapper |
| T2 | previewIsReadOnlyAndValidatesEveryChange |
| T3 | lineOwnershipReorderAndDifferentialSave |
| T4 | missingDepartmentAndDisabledApprovalGroupCannotReview |
| T5 | permissionAndStateMachine |
| T6 | concurrentReplayAndIndependentRequests |
| T7 | failureRollsBackRowsAuditHistoryAndClaimButNotNumber |
| T8 | concurrentEditsAndApproval |
| T9 | editSubmitAndWithdrawalRaces |
| B1–B4 | [浏览器脚本][browser]依次为助手填单批准、手工编辑驳回重提、丢响应重试作废、双页竞争与审计只读。最终数据库检查见 [run.ps1][mysql] |

本阶段交付物是行为对照。交付用时未测；新增业务手写代码 0、生成文件 0、共享运行模块改动 0；用途约束和角色变更成本未测；正确性以本轮回归与上述证据范围为限。未新增迁移、运行时、接口或页面。后续从后端根目录用 `./dev.ps1 verify requisition` 复核服务和契约，完整隔离环境用 `./dev.ps1 verify all -WithMatrix`。

本轮执行 `./dev.ps1 verify baseline` 和 `./dev.ps1 verify changed -Offline` 均通过。T1–T9 共 9 项通过，无失败或跳过。B1–B4 和 MySQL 回查仅核对脚本，未在本轮重跑。

**交给 M0.2**　以 F01–F10 定字段和数据源，以 A01–A07 定动作，以 R01–R03 和 V01–V04 定访问与视图，以 N01–N06 引用原生实现。保留 E01–E06 的稳定编号作为示例验收入口。V05 可移除且不影响主流程。不要把 G01–G05 中未决要求写成现有能力。

[service]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/service/impl/RequisitionServiceImpl.java
[controller]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/controller/RequisitionController.java
[action]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/domain/RequisitionAction.java
[save]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/domain/bo/RequisitionSaveBo.java
[line]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/domain/bo/RequisitionItemBo.java
[decision]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/domain/bo/RequisitionActionBo.java
[header]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/mapper/RequisitionMapper.java
[items]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/mapper/RequisitionItemMapper.java
[requests]: ../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/support/DocumentRequests.java
[api]: ../../openapi/erp/requisition/openapi.json
[sql]: ../../script/sql/update/V20261218_004__erp_requisition.sql
[tests]: ../../ruoyi-modules/ruoyi-system/src/test/java/org/dromara/erp/requisition/RequisitionTest.java
[browser]: ../../script/e2e/requisition.spec.mjs
[mysql]: ../../script/e2e/run.ps1
