# M4 构建、发布与回退

新库按 [M6.3 安装说明](m63.md) 的 install 清单部署。下文 V004、V005 适用于历史升级路径，两个路径不可叠加执行。

[技术路线](platform-roadmap.md) · [M3 办理边界](actions-and-workflow.md) · [迁移说明](../../script/sql/update/README-requisition.md) · [发布清单](examples/requisition.release-lock.json)

审批图与业务版本的最新规则见 [M6.5](m65.md)。业务序号可以共用物理流程图，切换只影响新单。审核逐版映射和流程摘要，复用图时无需导入流程 SQL。下文保留早期发布演练。

## 四个容易混淆的版本

| 标识 | 例子 | 用途 |
| --- | --- | --- |
| formatVersion | 0.2 | 统一定义语法 |
| application.definitionVersion | 0.1.0、0.2.0 | 版本归档中的业务定义版本。数据库与 API 的 definitionVersion 为对应发布序号 1、2 |
| erp_requisition.version | 1、2、3 | 单据乐观并发版本。每次成功写入递增 |
| erp_document_release.revision | 1 → 2 → 3 | 发布指针修订号。回退也递增，阻止旧发布计划重复生效 |

[基线定义](examples/requisition.application.json)绑定既有语义。[增量计划](examples/requisition.release-plan.json)追加 v2，调整详情摘要顺序，批准改为“批准并签注”并要求意见。该变更仅作试点演练。迁移后默认 v1，正式启用 v2 前需业务确认。定义切换以首次成功保存为界，未保存的本地草稿没有绑定版本。本阶段两版共用新建输入、列表、状态名、授权策略和存储结构。

### 为什么回退后仍能办理

- [005](../../script/sql/update/V20261219_005__document_release.sql)为已有申请补齐发布序号 1，另建按业务类型区分的活动版本记录。旧申请沿用原有业务含义。迁移前若实际存在多套历史定义，须先按来源建立对应关系，不能直接全量标为 1。
- [领用服务](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/service/impl/RequisitionServiceImpl.java)在幂等重放检查之后为新单读取并锁定活动行。创建同类单据会短暂串行。办理已有单据使用锁定表头的发布序号，不接受调用方赋值或改版。版本取自表头，旧幂等回执不重新选版。
- [动作绑定](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/requisition/domain/RequisitionAction.java)按发布序号编译动作规则。列表、详情与事务共用版本。页面按行选择按钮和意见要求，详情按返回的版本选择归档视图并显示定义序号。历史动作沿用所属单据的标签。权限仍按当前会话、组织和成员关系判断。未知版本不退回最新规则。
- 保存每个发布版本的完整定义和表单投影，历史已办单能按原定义打开。未增加每一次业务编辑前的完整字段快照，仍由 M3 的逐版本历史和差异审计记录变更。回退仅改变新单指针，无需降级程序、恢复备份或删除新单。

## 构建与审查

双仓并排，使用 PowerShell 7 和 Node 24，从后端根目录运行。仓库中的 [构建脚本](../../script/definition/release.mjs)读取固定路径，生成路径与手写模块分离。后端 Maven 直接打包受控归档，发布前须运行 review，单独 package 不代替验证。

```powershell
$ui = (Resolve-Path ../plus-ui).Path
npm.cmd ci --prefix script/definition --ignore-scripts --no-audit --no-fund
node script/definition/release.mjs --review $ui
```

审查每一处路径、前后值、版本序列、接口、服务代码和迁移变更，与已发布清单核对。清单记录后端 ERP Java 源码、前端表单运行时和适配器、OpenAPI、模型约束、SQL、编译器及定义依赖锁的摘要。文本统一 LF。摘要用于核对输入，审批人和批准记录仍由代码评审或发布流程保存。

本次只允许追加版本，变更限定在既有摘要重排、动作标签和已声明的意见非空约束。删除旧版本、改写旧版本定义或视图、字段来源、流转目标、物理模型及权限变化不能通过普通增量计划处理。若要改变共享契约、存储或手写服务，必须独立审查兼容性并重跑旧版用例。不得手改锁文件绕过旧版本检查。

```powershell
# 代入已审核的 --review 输出末行
$digest = '<reviewed digest>'
node script/definition/release.mjs --stage $ui $digest ./target/review-candidate
node script/definition/release.mjs --build $ui $digest
node script/definition/release.mjs --check $ui
./script/definition/verify.ps1
./dev.ps1 review
./dev.ps1 verify all -Offline -MySqlHome $mysql -RedisHome $redis -WithMatrix
```

stage 要求父目录存在、目标目录不存在。生成 definitions.json、views.json、manifest.json，便于离线比对。build 更新后端 models/requisition.releases.json、前端 src/views/erp/requisition/releases.json 及发布清单。view.json 仍为 M2 的共享列表与新建投影。中途失败不得部署，重建后再次验证。双仓制品和清单应一起归档，保留当次提交号与部署记录。可重复性覆盖上述 JSON 制品，不保证 Maven JAR 和 Vite 文件逐字节一致。

## 发布与回退演练

1. 备份并记录各状态单据、明细、历史、幂等回执和审计数量。按登记顺序执行迁移，已到 004 的库只运行 005 一次。MySQL DDL 可能分步提交，失败先核查表和列。空库和旧库分别通过浏览器初始化和 [旧库演练](../../script/definition/test-upgrade.ps1) 验证。
2. 所有节点部署同时含 v1、v2 的服务和前端，刷新旧客户端，核对清单、接口、资源及数据库版本。先保留 v1，抽查旧待审单和已批准单。切换期间不能混用 M3 服务或仅有 v1 的页面。
3. 在目标库读出当前活动版本和修订号。以实际值生成带前置条件的 SQL。命令只打印 SQL，需在已核对的环境以自动提交或显式事务执行。每次检查 ROW_COUNT() 恰好为 1。返回 0 时停止，重新读取指针并审查，不能直接覆盖。

```sql
SELECT active_version, revision FROM erp_document_release WHERE document_type='requisition';
SELECT definition_version,status,COUNT(*) FROM erp_requisition GROUP BY definition_version,status;
```

```powershell
# 初始为 v1、修订号 1 时发布
node script/definition/release.mjs --switch $ui $digest 1 2 1
# 已确认 v2、修订号 2 时回退
node script/definition/release.mjs --switch $ui $digest 2 1 2
```

4. 发布后新建 v2 单并提交，原 v1 在途单可空意见批准。回退后 v2 在途单仍要求意见，可填意见批准。重读两张单据及历史，检查新建重新选用 v1。重新执行首次发布 SQL 应影响 0 行。对比同一批原单的版本、明细、审计和回执，区分演练产生的正常新增。
5. 若发现 v2 办理逻辑本身存在缺陷，回退只能阻止更多新单使用 v2。暂停受影响动作，保留归档，修复兼容服务并复验在途单。不可直接改写单据绑定或删除 005。

## 办公设备借还反例

[发布反例](../../script/definition/release.test.mjs)允许归还动作改名，阻止把尚有未还数量映射成结清、替换保管员权限、改变设备行写入语义和归还数量限制。继续由 [借还事务实验](../../script/definition/loan.test.mjs)验证累计、竞争与重放。若未来变更余额算法，先复算旧流水、验证历史余额和版本化处理器，再决定迁移或并行保留旧算法。借还仍为实验，不会生成生产开关或修改真实设备数据。

## 2026-12-19 验收记录

- 运行 ./script/definition/verify.ps1，90/90 通过。[构建实验](../../script/definition/release.test.mjs)在两个新目录生成完全相同的定义、视图和清单，拒绝旧审核摘要、已存在目录、改写归档、版本倒序和不兼容变更。review 与双仓 diff --check 通过。核对运行用 ERP JAR 内的基线、存储、契约、双版定义四份资源，均与工作区一致。
- 运行 ./script/definition/test-upgrade.ps1 -MySqlHome $mysql，在 004 旧库插入待审批单、已批准单和关联记录，执行 005 后复核绑定版本、原状态、业务版本、物品快照、历史和回执。仅操作临时 MySQL。
- 原工作区 ./dev.ps1 verify changed -Offline 中 H2 领用 16/16，系统分类模块仍缺 CategoryBo 到 Category 的 MapStruct 转换器，整条命令失败。按 [M2 隔离方式](forms-and-lists.md)排除旧 target，指定实际前端根目录执行 ./dev.ps1 verify all -Offline -UiRoot $ui -MySqlHome $mysql，通过 MySQL 8.4.10 领用 16/16、契约、模板、前端类型与生产构建。[发布事务测试](../../ruoyi-modules/ruoyi-system/src/test/java/org/dromara/erp/requisition/RequisitionTest.java)检查原键重放、回退后旧单与新单、已办历史、明细、回执、审计及过期计划。
- 借还只在 SQLite 中验证原规则。部分归还后阻断提前结清提案，重放原回执、拒绝超还、继续逐行归清。没有为借还部署独立版本服务。
- 在隔离目录执行 ./script/e2e/run.ps1 -UiRoot $ui -MySqlHome $mysql -RedisHome $redis -Offline -MultiBrowser -Cluster。双节点 WebKit、Firefox、Chromium 66/66 通过，含 15 项领用测试。三种浏览器均通过 [v1 → v2 → v1 跨版本办理](../../script/e2e/requisition.spec.mjs)及原领用终态、成员和审计的 MySQL 回查。发布开关只在临时库执行。
