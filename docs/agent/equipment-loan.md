# M6 办公设备借还

## 实际交付

菜单「ERP 管理 → 办公设备借还」，路由 `/erp/loan`。后端、MySQL 和前端使用同一组发布归档。借用人、审批人和设备保管员分别用自己的账号操作。历史记录按单据版本排序，借出时一版可关联多条明细流水。

本阶段处理单组织内按设备代码和件数交接。代码由申请人填写，单内唯一，保存后保留行 ID 的设备代码不可改。示例中的 PC 可以表示同规格设备 5 件。不承诺跨单库存可用量，不管理单台资产序列号、损坏赔偿、逾期提醒或自动出入库。借出凭据用于记录交接依据，不能替代幂等键。

| 当前状态 | 操作与操作者 | 变化 |
|---|---|---|
| 新建 | 申请人填用途、设备代码、数量 | 生成草稿，版本 1，业务定义版本取当前发布指针 |
| 草稿 | 本人编辑或提交 | 编辑时核对保留行归属，提交进入待审批 |
| 待审批 | 有效审批组成员，禁止自审 | 填原因可退回草稿。批准后待借出，此时借出数为 0 |
| 待借出 | 保管员填写交接凭据 | 整单一次借出，逐行追加正数流水 |
| 已借出、部分归还 | 保管员选一行登记本次归还 | 逐行追加负数流水，单行归清后仍检查其他行 |
| 已归清 | 有查看权限且在可见范围内 | 只读，禁止继续归还 |

每行累计借出等于所有正数流水之和，累计归还等于负数流水绝对值之和。待还为两者之差。以 PC 5 件、投影仪 1 件为例，PC 分 2、3 件归还后单据仍为部分归还，投影仪归还 1 件才结清。客户端不能指定结清结果。

## 接入和权限

1. 在已有 001 至 005 的环境评审并执行 [006 增量脚本](../../script/sql/update/V20261220_006__erp_loan.sql)，只执行一次。004 提供共用历史、幂等表和 ERP 父菜单，005 提供发布指针。006 新建主表、明细和流水，初始发布版本为 1。部署匹配的后端与前端后再授权菜单。
2. 为三类角色分配 ERP 父菜单、借还菜单和 `erp:loan:` 下的 list、query、history。借用人另授 add、edit、submit，审批人另授 approve、reject，保管员另授 issue、receive。将审批人加入有效组 `LOAN_REVIEWER`，保管员加入 `LOAN_CUSTODIAN`。业务组和接口权限均须满足。仅具接口权限不能代替有效组资格。
3. 普通账号只读自己的单据，两个有效业务组可跨借用人查看。独立审计角色可另授 audit 扩大查看范围，仍要有对应查询权限。审计读取不赋予办理权限。隔离账号配置见 [roles.sql](../../script/e2e/roles.sql)，不得导入生产。
4. 草稿明细 1 至 50 行，每行 1 至 1000 件，借用用途最多 200 字。申请、编辑、审批、交接分用不同请求体。主键用长整型，浏览器保留字符串精度。权限、操作者、状态、余额和历史由服务端产生。

## 事务与追溯

入口见 [LoanController](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/loan/controller/LoanController.java)，事务见 [LoanServiceImpl](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/loan/service/impl/LoanServiceImpl.java)。

- 共享 DocumentRequests 先按操作人、操作码和 Idempotency-Key 占位。相同目标和内容返回首次结果，同键异参拒绝。客户端在未确认成功且内容相同时复用请求号。
- 更新以 READ COMMITTED 在事务内锁定单据主行，在锁内核对版本、角色和状态，再按明细汇总流水。全部办理入口遵守这一顺序，明细与流水没有绕过主行锁的写接口。不同单据无需竞争同一把业务锁。新建时短暂锁定本业务发布指针。
- 登记归还要求本单所属行且本次数量大于零、不超过该行待还数。返回 outstanding 或 settled 的业务结果，状态由归档中的 byOutcome 决定。主表更新同时匹配原状态和版本，失败回滚全部写入。
- `erp_document_history` 每版一条，包含操作者、时间、动作、前后状态及意见或交接凭据。`erp_loan_movement` 以单号、版本、明细 ID 唯一，与主从表复合外键约束归属。业务接口只能追加。详情展示当前各行累计和历史流水。用途、设备代码、数量及余量差异在系统数据变更中按模块 loan 和单据 ID 查询。历史时间线不重建任意版本的完整草稿。

## 构建、升级与回退

[运行定义及归档](../../ruoyi-modules/ruoyi-erp/src/main/resources/models/) 使用 erp.loan。[发布计划](examples/loan.release-plan.json) 只用于构建。早期 example.equipmentLoan 和 M5 模型输出保留为实验材料。V2 用于隔离验证，调整摘要顺序、批准按钮和批准意见必填，未替换默认 V1。退回原因两版都必填。

在后端仓库根目录执行下列 PowerShell 命令。review 输出可审查的差异、记录和摘要，build 需要传入审查过的摘要。switch 只打印 SQL。示例的修订号假定从未切版，实际以数据库查询为准。

```powershell
node script/definition/loan-release.mjs --review ../plus-ui
node script/definition/loan-release.mjs --check ../plus-ui
# 仅在评审通过后设置 $digest
node script/definition/loan-release.mjs --build ../plus-ui $digest
node script/definition/loan-release.mjs --switch ../plus-ui $digest 1 2 1
node script/definition/loan-release.mjs --switch ../plus-ui $digest 2 1 2
```

先部署包含全部新旧归档的所有节点与前端，再切换新建指针。核对 ROW_COUNT() 等于 1，等于 0 时重新读取修订号并复核操作。回退只影响后续新建，不撤销实际交接、不降级在途单、不删除历史归档。不要回滚到无法识别现存版本的包。旧的 M5 领用审核记录与原构建绑定，共享运行时变化后必须重新审核。

## 通用性验证与重开节点

| 节点 | 发现与处理 |
|---|---|
| M0、M1 | 实验映射使用简化表名。新增正式契约、存储和 SQL，流水只追加，余额只查询。请求、历史、发布指针、系统用户组和审计沿用已有能力。没有借还对领用 Java 包的引用 |
| M2 | DocumentView 的表单、列表、明细和输入投影直接复用。抽出两个页面共用的请求意图管理。交接进度、凭据和逐行归还选择由业务页面实现 |
| M3 | 固定目标无法表达结清。共享 DocumentModel 增加结果分支校验，要求原生处理器显式声明结果全集。领用维持固定流转。共享层不判断设备数量 |
| M4 | 提取通用归档、按业务界定依赖、按单据类型切版。领用无须绑定新增的借还服务，真正共享的运行时变化仍使旧审核失效 |
| 工程基线 | 注册表与 OpenAPI 测试不再固定领用动作。生成器从归档取得状态、可编辑状态、输入和动作，预览复用 DocumentView。预览仅支持单个明细集合，领域事务仍手写 |

变更演练把用途最大长度从 200 调到 80、把借出允许角色改为本人，以及将结清结果指向部分归还，三者均被兼容发布检查拒绝，旧单没有变化。前者需重开输入约束和 DTO 校验，明确旧值处理并更新测试。后者需重开角色绑定、授权、负例和旧单策略。允许摘要排序、按钮文案和意见必填的受限变更。参见 [发布测试](../../script/definition/release.test.mjs)。

## 成本口径

统计物理行，含空行和注释，计入本次新增业务文件，已有共享文件的增量另列影响范围。两仓有前序未提交文件，不以整仓 Git diff 估算本次成本。

| 新增部分 | 文件 | 行 |
|---|---:|---:|
| 借还 Java 业务包 | 4 | 393 |
| Vue 页面、手写 API 适配 | 2 | 192 |
| SQL 迁移和发布入口 | 2 | 100 |
| 定义、映射、契约、版本计划 JSON | 4 | 517 |
| 业务 Java 测试和浏览器用例 | 2 | 265 |
| 生成的 OpenAPI、客户端、前后端归档及锁 | 7 | 2296 |

Java 与页面适配合计 585 行。对照领用 Java 包剔除 Preview 文件后 703 行，加页面和 API 适配 250 行，共 953 行。两端相差 368 行。领用另有目录、单号、部门审批、助手集成，借还另有流水和余额，无法将差值归因于平台，也不能据此折算人日。共享变更包括模型运行时、发布器、工程登记与契约测试、生成器、前端请求管理和隔离回归。两端仍手写控制器、服务、入口页面及动作绑定，生成的预览没有直接发布。

单独核对后端共享改造。按 M5 隔离源码与本次源码的 27 个已有工程文件比较，git diff --no-index --numstat 忽略换行差异后为 +264/-90。扣除快照之后、M6 之前已存在的 M5 候选版本逻辑和测试 +24/-2，M6 约 +240/-88。范围包括生成器和模板、基线登记、运行时、版本工具、测试和隔离角色，排除文档、生成锁和上表独立文件。前端另从领用适配提取 19 行请求意图管理并保留原导出。核心 DocumentView 组件本次未改动。

本机 2026-12-19 19:48 首次写入迁移，19:56 首次浏览器跨角色通过，20:03 增量与隔离全量构建通过。前两段各约 8、7 分钟。仅记录工具执行期间的墙钟时间，含并行构建，未测需求确认至首次写入耗时和人工实施工时。20:10 双节点三浏览器回归完成，Playwright 报告用时 6.8 分钟。

## 可复验的验收记录

以下命令从后端根目录执行。$ui 指向配套 plus-ui，$mysql、$redis 为隔离测试二进制目录。全程未操作生产数据和生产发布指针。

| 检查 | 结果与证据 |
|---|---|
| `./dev.ps1 review` 及两仓 `git diff --check` | 通过。核对菜单、模块依赖、生成客户端、两业务归档及指纹 |
| `npm.cmd test --prefix script/definition` | 98/98，含历史审核失效、用途与权限变更阻断、切版范围检查 |
| `./dev.ps1 verify requisition -Offline` | 领用 16/16 通过 |
| `./dev.ps1 verify loan -Offline -UiRoot $ui -MySqlHome $mysql` | 隔离 MySQL 8.4 上借还 7/7。另一次联合 MySQL 回归为借还 5 项与领用 16 项，之后补充了两项借还测试 |
| `./dev.ps1 verify changed -Offline` | 最终通过，基线 16 项、系统及 ERP 共 39 项、模板编译 1 项、OpenAPI 12 项、Vue 类型与生产构建。初次遇到原工作区转换器缺失，将系统模块的旧 target 备份后重建复测 |
| `./dev.ps1 verify all -Offline -UiRoot $ui` | 隔离构建通过。另将生成预览与对应生成 API 配套，使用 vue-tsc 单独检查通过 |
| `./script/e2e/run.ps1 -UiRoot $ui -MySqlHome $mysql -RedisHome $redis -Offline -Cluster -DocumentsOnly -ReusePackage` | 双节点 Chromium 6/6。隔离重新打包后，核对 JAR 内 loan 的 application、contract、storage、releases 与最终源文件逐字节一致 |
| `./script/e2e/run.ps1 -UiRoot $ui -MySqlHome $mysql -RedisHome $redis -Offline -Cluster -MultiBrowser -ReusePackage` | WebKit、Firefox、Chromium 合计 69/69，无跳过、无重试。三组 MySQL 单据、成员及审计回查通过 |

[Java 回归](../../ruoyi-modules/ruoyi-system/src/test/java/org/dromara/erp/loan/LoanTest.java) 验证自审、退回、权限停用、越权读写、跨单明细、超还、并发、回滚与重放。测试还验证 V2 回退后新单为 V1，旧单仍受 V2 约束。

[浏览器回归](../../script/e2e/loan.spec.mjs) 分别登录三个账号，在 V2 创建并提交后回退，原单批准意见仍必填。保管员借出 5 件，按 2、1、2 归还。首次归还同时发往 A、B 两节点，只有一个请求成功，另一请求返回版本冲突，重放成功请求的回执一致。最终查到 7 个历史版本、4 条交接流水、累计归还 5 件、净余量 0 及结清审计。旧修订号的切版计划不能再次生效。
