# M1 · 领用模型、数据来源与写入边界

[路线蓝图](platform-roadmap.md) · [业务定义](examples/requisition.application.json) · [可信字段约束](examples/requisition.contract.json) · [物理映射](examples/requisition.storage.json) · [004 迁移](../../script/sql/update/V20261218_004__erp_requisition.sql) · [借还反例](equipment-loan-review.md)

## 从模型到已部署服务

业务定义保留逻辑名、类型、来源、关系和约束。独立可信约束固定应用、根实体、子实体和受保护来源。新增 storage 文件只记录物理表、列、父键、维护列及原生资源归属。沿用格式 0.2，未改 004 迁移、接口或现存单据。

[ERP 构建](../../ruoyi-modules/ruoyi-erp/pom.xml)只将审核过的三份领用 JSON 复制到类路径 models 目录。打包时需要仓库中 docs/agent/examples 目录。部署后不读取工作区文件。[DocumentModel](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/support/model/DocumentModel.java) 在适配器初始化时解析模型，核对实体集、持久字段、受保护来源、集合归属和父键。[领用绑定](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/mapper/RequisitionStorage.java)核对保存 BO、行 BO 的属性集合和已注册目录。没有运行时上传定义、任意表读写接口或自动执行 DDL 的入口。

[表头 Mapper](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/mapper/RequisitionMapper.java)和[明细 Mapper](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/mapper/RequisitionItemMapper.java)按映射构造查询列和别名，将原生 SQL 模板中的逻辑字段解析为物理列。表列来自构建资源，值继续通过 JDBC 参数绑定。锁、可见范围、状态条件、赋值时机和事务仍由[领用服务](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/service/impl/RequisitionServiceImpl.java)与原生 Mapper 执行。服务会读取明细数量上下限、事由长度、数量区间和取号规则。现有 HTTP 校验注解也生效，改约束须一并复核。

## 按一笔申请追踪数据

| 来源 | 落库和回读 | 允许的修改 |
|---|---|---|
| 服务生成 ID，ERP_LY 独立取号 | erp_requisition.id、document_no，单号唯一 | 仅创建，事务失败允许跳号 |
| 登录用户与所在部门 | applicant_id、applicant_name、dept_id | 创建时固化，改名或换部门后编辑仍保留原值 |
| 表单输入 | apply_date、reason | 新增或合法编辑。已有单据 ID 从路径取得，version 只作为前置条件 |
| 状态动作及数据库 | status、version、submit_time、approve_by、approve_time，另有 create_time、update_time | 状态机、版本更新与时间维护。allowedActions 每次授权计算，不落表 |
| 申请单及其独占明细 | erp_requisition_item.requisition_id 外键指向表头 id，明细 id 独立，父键与 line_no 联合唯一 | 父键由服务注入。行号按提交顺序从 1 起。整单替换按行键做差异写入 |
| 物品与数量 | item_code、quantity | 新行代码从目录选取，保留行不可换码。数量由申请人填写，单内代码不可重复 |
| [办公用品提供方](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/service/impl/OfficeSupplyCatalog.java) | category_code、item_name、specification、unit | 目录仍是 Java 清单，sys_category 中 ERP_SUPPLY / OFFICE 决定可用性。只有新行查当前目录并固化快照 |
| 请求、事件和变更 | erp_idempotency、erp_document_history、sys_data_change | 原生服务持有，不能用申请表单写入。一次成功操作对应一个版本、一条历史和首次回执，字段差异可为零条或多条 |

**写入顺序。** 校验输入和权限 → 核对请求键 → 锁表头并检查状态、版本和操作者 → 建立新行快照或复用旧行 → 处理重排、删除和新增 → 保存历史、差异和回执。旧行 ID 必须属于本单且只出现一次。交换行号时先腾出原位置。删除旧行后再选同一代码视为新行，重新取快照。任一校验失败不保留本次版本、明细、历史、回执或审计。

**历史语义。** 测试先保存 P001「A4打印纸 / 80g / 包」，用可替换提供方模拟「新版纸 / 90g / 箱」。旧单改量仍读到 80g，新单取得 90g。再让数据库分类失效，原行继续可读可改，新行保存失败。历史快照指单据上保留的值，删除行的完整内容、每个旧版本的整张表单和当时采用的定义尚未归档。G04 继续留给 M4。提交时是否重新校验目录及重复物品分批领用的产品规则仍待确认。

## 借还反例与可扩展范围

[借还映射](examples/equipment-loan.storage.json)只用于实验，不打进 ERP 产物。借用申请行 line 属于可编辑草稿。movement 是原生动作追加的借还事实，balances 是基于流水的查询视图。两者分别标成 appendOnly、derived，不能复用申请行的 replaceAll。实验核对真实 SQLite 列、表和视图，并将明细表故意改指这两项资源，均在 /entities/loanLine/table 报 COLLISION。外部资源登记用于检查所有权，实际写保护仍依靠服务和数据库权限。

当前模型支持一个根和直接独占子集合。未验证嵌套单据、共享子实体、跨库事务或声明式任意更新。数据源替换应保留稳定物品代码与新行采集规则。增加原生业务应给出可信输入、外部资源归属和具名服务，避免在通用保存中加入借还专用分支。

## 变更检查和复验

从后端根目录运行。首条命令按锁文件恢复 Node 依赖。MySQL 命令使用本机安装目录启动临时实例，不复用业务库。

```powershell
./script/definition/verify.ps1
$base = 'docs/agent/examples/requisition'
node script/definition/storage.mjs "$base.application.json" "$base.contract.json" "$base.storage.json"
./dev.ps1 verify requisition -Offline
./dev.ps1 verify requisition -Offline -MySqlHome $env:PILOT_MYSQL_HOME
```

[差异命令](../../script/definition/storage.mjs)前三个参数为候选定义、可信约束、候选映射。再传入原定义、原映射即可输出 changes。errors 非空返回 1，命令执行失败返回 2。变化本身供审查，工具不推断重命名、不执行迁移，也不比较所有角色与状态变化。

```powershell
# $candidate 是候选副本的路径前缀，$base 是当前已审查样例的路径前缀
node script/definition/storage.mjs "$candidate.application.json" "$base.contract.json" "$candidate.storage.json" "$base.application.json" "$base.storage.json"
```

[变更反例](../../script/definition/storage.test.mjs)给表头试加必填的 location 字段。缺列时返回 UNMAPPED，定位到 /entities/request/columns/location。补上 use_location 只能通过静态映射，还需设计存量回填、追加迁移、同步原生读模型、写入适配器、BO、OpenAPI 和视图。收紧 reason 长度会提示 historicalData。角色变更需另审 guard、可见范围和权限测试。本阶段未添加真实 location 列。

[数据库验收](../../ruoyi-modules/ruoyi-system/src/test/java/org/dromara/erp/requisition/ModelAssertions.java)在迁移后的独立库中核对两张表的列集合、字段类型、可空性、读记录、主键、外键、单号唯一性和明细行号联合唯一性。[领用集成测试](../../ruoyi-modules/ruoyi-system/src/test/java/org/dromara/erp/requisition/RequisitionTest.java)验证读写、目录替换、保留行换码拒绝、字段边界、回滚与既有 E01–E06 服务行为。测试不依赖现网数据。

**交付记录。** 定义与数据模型测试 74/74，含新增 13 项存储测试。H2 与隔离 MySQL 8.4.10 各 12 项领用测试通过。新增生产 Java 文件 3 个，生成业务文件 0，未改公共模块、前端源码或生产表。完整交付用时未测。用途长度已做差异实验，审批角色变更未实测。M2 先复用这些字段和来源生成或渲染领用视图，前端只消费可展示的业务信息，不暴露物理映射。

**打包与浏览器回归。** 2026-12-19 执行 `./dev.ps1 verify requisition -WithMatrix` 时，系统模块生成文件缺失，重试打包虽成功，实际登录仍因缺少 SysClientToSysClientVoMapperImpl 报错。使用相同后端源码及模型文件，在排除已有 target 的独立目录执行 `./mvnw.cmd -pl ruoyi-admin -am package -DskipTests '-Dpilot.classifier=e2e' -o`，确认转换器已生成。将本次新包放入测试脚本使用的 ruoyi-admin/target 后运行以下命令。仅在核对产物来自当前源码后使用 ReusePackage。

```powershell
./script/e2e/run.ps1 -UiRoot (Resolve-Path ../plus-ui).Path -MySqlHome $env:PILOT_MYSQL_HOME -RedisHome $env:PILOT_REDIS_HOME -Offline -MultiBrowser -Cluster -ReusePackage
```

双节点 WebKit、Firefox、Chromium 共 63/63 通过，含 12 项领用浏览器用例。三个引擎各自的 MySQL 终态、成员和审计回查通过。核对了批准、驳回重提、并发编辑及响应丢失后重试，未在业务代码中绕过登录流程。
