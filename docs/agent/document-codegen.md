# M6.1 从统一定义生成可运行的单据代码

本次把领用和设备借还原本手写的接入代码换成项目直接编译的源码。在 [M3.2](workflow-requisition.md) 与 [M3.3](workflow-loan.md) 的两套真实业务上验证。现有菜单、URL、operationId、动作、历史版本和在途流程保持不变。没有对运行环境执行安装 SQL、发布或切版。

> 当前入口见 [M6.6 源定义与登记](m66.md)。先编辑 definition.json 与 modules.source.json，再生成运行模型、映射和注册表。四单直接目标共 35 个。审批版本规则见 [M6.5](m65.md)。以下保留 M6.1 的历史数据。

## 生成链路

1. [入口](../../script/definition/codegen.mjs) 按 [源登记表](../../script/baseline/modules.source.json) 发现 document 单据，读取 M0 业务定义、M4 发布计划与原生接入信息。领用源在 docs/agent/examples，借还源在 ERP 模块的 models 资源目录。M4 compile 负责按版本重放允许变更。
2. [生成目标](../../script/definition/document-target.mjs) 从 queries、views.form、lifecycle.actions、execution 和可选扩展提取契约。原生绑定只声明现有 Java 类型、会话字段、服务调用约定和流程标识。参见 [领用绑定](../../script/definition/bindings/requisition.json) 与 [借还绑定](../../script/definition/bindings/loan.json)。绑定文件属于受审的开发输入，不能由运行时表单提交。
3. 两个业务各生成 6 个文件。原有 OpenAPI 链路从实际编译的控制器导出契约并生成类型和请求函数。页面通过生成的适配入口使用这些函数。M4 继续归档各版本的 DocumentView、业务定义和锁文件。
4. [发布器](../../script/definition/release.mjs) 调用同一渲染函数，逐个检查目标内容，将生成器、原生绑定和前端适配加入对应业务指纹。旧审批图的摘要保持不变。生成和切换版本是独立操作。

| 生成目标 | 直接使用方 | 手写边界 |
|---|---|---|
| controller/*Controller.java | Spring MVC、权限拦截和 OpenAPI | 原生请求类型、服务接口、授权与事务 |
| service/*Workflow.java | 业务服务与 ApprovalPolicy | 选择候选人、判断审批结果对业务的影响 |
| models/*.approval.json | DocumentModel 与工作流适配器 | 显式图的编码、节点和 ID 由开发者审核。仅调整动作标签或摘要顺序时，自动展开逐版映射 |
| script/sql/workflow/*.sql | 隔离安装和部署评审 | 已安装的版本不重复执行，扩版只安装本次新增图 |
| src/api/erp/*/index.ts | Vue 页面 | generated/api.ts 和 types.ts 仍由 OpenAPI 唯一维护 |
| src/views/erp/*/document.ts | 两个业务的 index.vue | 助手交互、目录选择、交接进度、归还行选择与特殊输入 |

两端共享的 bindDocument.ts 提供分页、筛选、版本定位、任务打开和历史查询。已办按任务反查当前单据，沿用既有只读约束。申请人身份、权限和候选人来自服务端。提交、退回、批准、撤回和作废由单级审批接入。借出、归还的输入类型进入原生服务，不能进入审批操作映射。借还继续锁单、累计每行实际流水、检查超还、判断全部归清。

## 操作手册

在后端仓库运行。默认前端为相邻的 plus-ui。先看暂存结果与差异，确认后再使用本次审阅得到的摘要。

```powershell
$ui = (Resolve-Path ../plus-ui).Path
$stage = Join-Path $env:TEMP ("document-preview-" + (New-Guid))
node script/definition/codegen.mjs --stage $ui $stage
node script/definition/codegen.mjs --review $ui
node script/definition/codegen.mjs --write $ui <替换为审阅摘要>
node script/definition/codegen.mjs --check $ui
```

- stage 只写一个新目录，后端保持仓库相对路径，前端在 ui 子目录。重复使用同一目录会拒绝。review 输出变动文件及前后哈希，实际内容以 stage 结果比对。
- write 校验整个批次的摘要。文件在审阅后变化会使摘要失效。非生成的 Java 和 TypeScript 文件不会被覆盖。JSON 与 SQL 为专用生成路径。跨仓文件写入没有分布式事务，发生 I/O 错误时先检查工作区，再重新审阅。
- check 只读。发现目标漂移时修改定义、接入信息或生成器，再重新生成。不能通过修改已发布审批图消除差异。
- 接口变化时执行 `./dev.ps1 diff <业务名> -Offline`，审阅后用 `./dev.ps1 generate <业务名> -Offline` 同步 OpenAPI 客户端。若接口没有变化，保留原客户端及快照。按 [M4 发布流程](build-and-release.md) 用对应 release.mjs 或 loan-release.mjs 复核并构建归档。任何涉及业务版本的发布仍需人工审阅。
- ruoyi-gen 的 FreeMarker 单据模板保留为建模预览。不要把预览输出和 M6.1 的正式控制器放进同一个编译目录。CRUD、树和本次单据生成的入口各自独立。

## 验证

```powershell
npm.cmd test --prefix script/definition
./dev.ps1 review
./dev.ps1 verify changed -Offline -UiRoot $ui -MySqlHome $mysql
./script/e2e/run.ps1 -UiRoot $ui -MySqlHome $mysql -RedisHome $redis -Offline -Cluster -DocumentsOnly
```

[生成测试](../../script/definition/codegen.test.mjs) 在两个空目录重建，逐文件比对；核对已安装图 SQL 和绑定，拒绝错配类型、版本断档、节点冲突、非法标识与过期摘要。改名样本只验证渲染可移植性，没有将它计为第三个已运行的业务。

### 2026-12-20 验收结果

- 在空目录重建 12 个单据文件，使用编译后的 OpenAPI 导出再生成两套客户端、快照和摘要。20 个文件与工作区逐文件一致，比较时统一换行符。
- verify changed 命中六模块和模板。基线 16 项、系统与 ERP 40 项、模板 1 项、OpenAPI 12 项通过。定义与生成实验 102 项通过。Vue 类型检查、生产构建、review 和双仓差异检查通过。
- 从暂存结果重新放入后端生成源码，离线打包后启动两个真实服务节点、MySQL 和 Redis。Chromium 的 8 个场景与 MySQL 事后核对通过。领用覆盖主从增删排序、助手、退回重提、审批与撤回竞争、回滚、幂等和版本回退。借还覆盖三角色、两版审批、批准后借出、两行多次部分归还、并发、超还拒绝、结清与历史。
- 初版 SQL 模板缺节点名，已在写入前按既有图修正。共享页面适配最初把可选响应数据声明为必填，已补空响应处理并重新编译和回归。未手改生成结果。

## 成本口径

使用 M3.3 结束后、本轮修改前的工作树快照。逐业务统计 ERP Java 包及前端 views/erp、api/erp 对应目录下的 Java、Vue、TypeScript 物理行，计入注释和空行，含领用助手。两次均排除 OpenAPI 已生成的 308 行。本轮新增生成文件由文件头识别，不计入手写行。以下统计包括未修改的领域逻辑。

| 业务 | 之前手写 | 目前手写 | 减少 | 当前由新生成器管理的 Java/TS |
|---|---:|---:|---:|---:|
| 物品领用 | 1,442 | 1,242 | 200，13.9% | 207 |
| 设备借还 | 645 | 494 | 151，23.4% | 178 |
| 合计 | 2,087 | 1,736 | 351，16.8% | 385 |

这 351 行只衡量业务侧手写量。共享生成入口和渲染器共 327 行，共享前端适配 77 行，两个接入配置 84 行，新增生成测试 74 行。另有工程检查、模型、发布器和策略的修改。两张单的手写代码节省尚不足以覆盖平台投入。收益主要在于审批节点、接口、页面和版本图可以一起校验。没有可比的人工作业计时，无法据此承诺减少多少人日。

每张单的 6 个生成文件由定义和绑定集中管理。仍需设计业务模型、角色与权限、业务数据表和菜单、原生接口及命令类型、领域实现和专有 UI。首个可运行的业务仍需开发人员参与。后续评估应通过第三个真实业务记录建模、原生开发、集成和回归分别耗时。

## 适用边界

当前支持已登记的 ERP 主从单据、固定分页查询与约定动作、单级审批和原生履约。新增不同审批拓扑、输入派发方式或复杂查询时先回到 M0、M2、M3 扩展语义及校验。生成器不解释任意表达式，不推断库存、余额、金额或并发规则，不生成新的业务数据迁移，不自动发布。
