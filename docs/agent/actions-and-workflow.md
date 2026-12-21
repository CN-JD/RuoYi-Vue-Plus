# M3 动作与流程

2026-12-19 · [路线](platform-roadmap.md) · [行为编号](requisition-behavior-map.md) · [IBPS 对照](form-engine-trial.md) · [领用定义](examples/requisition.application.json)

## 一次操作的执行路径

1. [视图构建](../../script/definition/view.mjs)把状态来源、是否允许编辑整单、命令输入约束投影到前端，按动作标识核对 OpenAPI 路由、operationId 和请求字段。角色、组、脚本和数据表不下发。视图过期、审批端点错配、未经绑定的动作都阻止交付。
2. [部署模型](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/support/model/DocumentModel.java)读取包内生命周期定义，解析固定目标和 $same。[领用动作](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/domain/RequisitionAction.java)绑定已实现的输入类型与授权策略，校验新增目标匹配原生 DRAFT 写入。未知守卫、未绑定的非空字段、需要原生结果的分支不能按固定流转执行。模型随构建发布，不接收请求提供的规则。
3. [服务](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/service/impl/RequisitionServiceImpl.java)从同一个 allowed 判定生成列表和详情的 allowedActions。页面取服务端授予动作、当前状态和已注册客户端命令的交集。打开编辑时重读详情。按钮只做提示，真正写入由接口权限、会话、数据可见范围、动作资格、行锁和版本校验决定。
4. 同用户、动作、幂等键及相同载荷可重放原回执，审批前复核有效成员和禁止自审。新请求在锁内重读原单，检查源状态、操作者和版本。保存主从、逐版本历史、字段差异审计和回执在同一事务内完成。失败回滚，已分配的流水号允许留空。
5. 主表和明细只接受保存输入，动作只接受版本和可选意见。三类正式 BO 都拒绝额外字段，旧客户端如曾把完整 VO 回传需改用保存投影。没有引入表结构或接口路径变化。

## 权限矩阵

下表均以具备对应接口权限为前提。申请人仅指本人，审批人须为同部门且部门有效、在 ERP_APPROVER 有效组内，或具备管理员资格。管理员也不能自审。审计权仅扩展可见范围。

| 节点与操作者 | 主字段 | 明细操作 | 动作与结果 |
| --- | --- | --- | --- |
| 新建 | 申请日期、领用事由 | 新增、选品、改量、重排、删除 | 新增成功为 DRAFT v1 |
| DRAFT、REJECTED 本人 | 编辑时同上 | 旧行可改量、调序、删除，换品须删旧增新 | 保存原状态，提交到 PENDING，作废到 VOIDED |
| PENDING 本人 | 只读 | 只读 | 撤回到 DRAFT，清空提交时间 |
| PENDING 其他有效审批人 | 只读 | 只读 | 批准到 APPROVED，驳回到 REJECTED。按单项权限分别授权 |
| APPROVED、VOIDED 或仅审计 | 只读 | 只读 | 无写入动作 |

角色和状态控制是否允许写整单，字段来源控制可写列，既有行的 immutable 约束和目录快照控制换码，表格 controls 控制可见操作。服务端验证行归属、原代码、数量、重复及集合大小。当前采用整单替换，隐藏某个按钮不会单独禁止对应的数据变化。若以后要求“允许改量但禁止删行”，先在服务端对新旧行差异授权，再开放相应配置。当前没有通用的任意字段隐藏或逐按钮授权后台。

## 意见、历史与审计

借鉴 IBPS 分离办理输入与业务字段。批准可留空，驳回必填，意见最多 200 字。页面提交去除首尾空白的文本。历史按版本显示操作人、动作、前后状态、意见及时间。历史接口和服务分别检查 history，且服务复核单据可见范围。审批意见保存在操作历史，变更日志按差异记录状态、日期、事由及按行 ID 组织的行号、物品代码和数量。一次写入对应一条版本历史，差异条数随实际变化而变。完整历史表单回读留给 M4。

## 验收定位

- [服务测试](../../ruoyi-modules/ruoyi-system/src/test/java/org/dromara/erp/requisition/RequisitionTest.java)与[浏览器测试](../../script/e2e/requisition.spec.mjs)覆盖 E01 批准及重放、E02 驳回编辑或直接重提、E03 撤回和作废、E04 数据范围及自审、E05 同键并发与撤回批准竞争、E06 审计故障回滚。无效写入比对主从详情和五张表记录数。
- G01 用真实 HTTP 检查空白、超长、空行集、101 行、数量越界、版本形态错误、冒填申请人、单号、状态、单位和动作夹带明细。G03 检查单项审批权限、管理员自审及跨部门审批、无历史权、驳回后作废和时间字段。
- G02 沿用旧快照，新增行校验当前目录，提交不重查目录。无部门申请人仍可提交，普通审批人无法处理。是否前置拦截仍待产品决定。G04 定义版本绑定与回退交给 M4，G05 多级审批、发放与库存等继续登记 S05。
- [借还定义](examples/equipment-loan.application.json)验证批准后才能借出，保管员归还命令仅接受行标识、数量。[视图断言](../../script/definition/view.test.mjs)拒绝以归还动作打开整单编辑。[SQLite 反例](../../script/definition/loan.test.mjs)从待审开始，按借出行累加流水，覆盖多次部分归还、首次归清、超还、同键重放、异键争用和回滚。outstanding/settled 由事务计算，客户端不得指定。该样例尚未作为生产模块接入 Java 或浏览器。
- 本轮复用原页面、原工作流服务和事务表。未增加生产模块或生成一套平行流程，未测新业务交付工时。后续如果引入流程引擎，先验证同一动作仍只有一个写入方。

## 复验记录

后端根目录运行以下 PowerShell 命令。$ui 指向实际 plus-ui，$mysql 为 MySQL 8.4 安装根目录，$redis 为 Redis 7.4 可执行文件目录。隔离目录需先按 [浏览器说明](../../script/e2e/README.md) 安装测试依赖。视图变更时先执行 node script/definition/view.mjs --write $ui。

```powershell
./script/definition/verify.ps1
./dev.ps1 review -UiRoot $ui
./dev.ps1 verify changed -Offline -UiRoot $ui
./dev.ps1 verify requisition -Offline -UiRoot $ui -MySqlHome $mysql
./dev.ps1 verify all -Offline -UiRoot $ui
./script/e2e/run.ps1 -UiRoot $ui -MySqlHome $mysql -RedisHome $redis -Offline -MultiBrowser -Cluster
```

双节点 WebKit、Firefox、Chromium 63/63 通过，其中领用 12 项。三个浏览器均完成 MySQL 终态、版本、明细、历史、回执、成员和审计回查。

定义测试 85/85，review 与双仓 diff --check 通过。原工作区 verify changed 中领用 15/15 通过，系统模块复现 M2 的 CategoryBo 到 Category 转换器缺失，整体失败。按 [M2 隔离方式](forms-and-lists.md)复制源码并排除已有 target，MySQL 8.4.10 领用 15/15 通过，H2 全量 verify all 通过，含 OpenAPI、前端类型检查与生产构建。未修改系统模块或清除原目录构建产物。
