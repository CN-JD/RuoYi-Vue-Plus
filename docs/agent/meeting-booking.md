# M6.2 会议室预约接入记录

2026-12-20，双仓隔离验证。范围是办公协作中的会议室预约，未发布到生产，未接入企业真实会议室目录。现有领用验证单据内流转，借还验证审批结束后的逐行累计。本次考察不同单据竞争同一资源，审批成功和取得资源必须同时成立。继续复用系统账号、用户组、动态表单、工作台、变更记录和 Warm-Flow。

## 可执行的业务约定

本次自主选取以下边界，实际启用前应由业务方确认。按上海时间判断未来时间，同一单同一天，1 至 8 间不同会议室，每间一个整点区间，08 时至 20 时，含起点、不含终点。9 至 11 点和 11 至 12 点不冲突。未包含跨天、周期会议、座位容量、日历同步、签到、改期或自动释放未到场预约。过期时段按日期隔离，已使用时段保留。需要换时段时，已预约且尚未开始的整单可取消后重新申请。

| 操作 | 权限、事务和结果 |
| --- | --- |
| 新增与编辑 | 申请人从启用目录选择会议室。服务端检查明细归属、时段、重复和目录有效性，保存名称快照，禁止从请求指定状态和操作人 |
| 提交 | 草稿按原始定义版本进入统一待办，排除申请人。此时没有占用记录 |
| 退回和重提 | 审批人填写意见，申请人从原待办办理，同一实例重新进入审批 |
| 批准 | 审批人需有菜单权限、属于 BOOKING_REVIEWER 并具备节点办理资格。办理意见必填。流程推进、所有时段写入、单据更新、幂等回执和历史共用数据库事务 |
| 冲突 | 按会议室代码与小时顺序写入，erp_room_slot 以会议室、日期、小时为主键。冲突抛出异常，失败方保留原版本、原待办，不留部分占用。可退回调整，或资源释放后直接办理 |
| 取消 | 申请人在首个时段开始前填写原因，整单释放，核对删除行数。审批实例保持结束，单据变为 CANCELLED |
| 追溯与回退 | 已办只读查看当前单据与历史，变更记录保存字段差异。切换默认版本只作用于新单，老单继续用原表单和流程绑定 |

## 如何接入

1. 在 [统一定义](../../ruoyi-modules/ruoyi-erp/src/main/resources/models/booking.application.json) 及同目录 contract、storage 文件描述字段、明细、数据源、生命周期、权限、存储和审计。登记 [模块](../../script/baseline/modules.json)、[原生类型及流程绑定](../../script/definition/bindings/booking.json) 和 [升级计划](examples/booking.release-plan.json)。V2 改批准按钮和审批节点标识，未测试破坏性数据迁移。
2. 依据 [迁移](../../script/sql/update/V20261220_007__erp_booking.sql) 安装目录、申请、明细、占用表、默认版本、菜单及审批组。已有系统按迁移顺序升级，需具备 V004、V005 的共享表及 workflow/approval.sql 的流程关联表。安装生成的 [流程图](../../script/sql/workflow/booking.sql) 前核对 ID 与编码。正常部署不安装 script/e2e/roles.sql，需自行维护 erp_room，授权申请人和审核人菜单、工作台及组成员。
3. 原生实现位于 [服务](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/booking/service/impl/BookingServiceImpl.java) 与 [日历规则](../../ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/booking/service/impl/BookingCalendar.java)。独立实现数据库并发约束，公共生成器不解释资源规则。
4. 在后端根目录执行下列命令。审阅实际差异后使用每次 review 的摘要，旧摘要不能复用。首次 diff 显示新增接口属于预期，导出后继续核对生成结果。发布构建只更新仓库产物，默认版切换另行审核。

```powershell
node script/definition/codegen.mjs --review ../plus-ui
node script/definition/codegen.mjs --write ../plus-ui <生成摘要>
./dev.ps1 diff booking -Offline
node script/openapi/sync.mjs generate ../plus-ui booking
node script/definition/document-release.mjs booking --review ../plus-ui
node script/definition/document-release.mjs booking --build ../plus-ui <发布摘要>
./dev.ps1 review
```

M2 和 M6.1 增加可选标准页面模板，复用 DocumentList、DocumentForm、任务路由和操作投影。适合标准新增编辑、目录明细、文本办理意见。结构化交接命令如借还的多行归还必须保留原生页面，生成测试会拒绝误选。M4 将借还脚本内写死的输入映射移入绑定，通用脚本校验主从写入字段和 OpenAPI 操作，借还保留命令入口。既有领用仍有独立发布入口。共享生成依赖变化刷新两张旧单发布锁，未改旧流程图及业务实现。

## 成本实测

按 09:41:38 两仓工作区快照对比，物理行含空行、注释和 JSON 排版，忽略行尾差异，排除已有未提交改动、依赖、构建目录及本文档。配置按需维护的源文件计，即使由脚本辅助填写也计入。分项不重复计数。

| 项目 | 文件或范围 | 行数 |
| --- | --- | ---: |
| 手写运行代码 | Java 类型 42、接口 14、服务 194、日历 108，前端 0 | 358 |
| 配置 | application 443、contract 20、storage 46、绑定 43、升级计划 8 | 560 |
| 注册与迁移 | 注册净增 26，手写 SQL 56 | 82 |
| 业务测试 | MySQL 测试 87、浏览器 140、隔离数据 15 | 242 |
| 共享改造 | 生成器、模板、发布工具、借还绑定、工程检查与测试入口等 10 个文件，新增 252、删除 61 | 净增 191 |
| 直接生成 | 控制器、审批接入、绑定归档、流程 SQL、API 门面、页面适配和 Vue 页面共 7 个文件 | 354 |
| 接口派生 | OpenAPI 契约、摘要、TS 请求与类型 | 912 |
| 发布派生 | 模型、视图、发布锁 | 1441 |

另有两份旧锁合计替换 6 行。跨仓修改涉及后端 ERP、system 测试、SQL、工程脚本、发布归档和前端 API、页面。workflow、common、system 生产 Java 变更均为零，原两个业务运行代码变更为零。共享改造有成本，不能用生成行数推算节省的人日。

本次按本机时间记录。09:41:38 开始，09:43:32 定义与存储通过，09:45:55 完成首次生成及接口同步，09:47:18 原生服务就绪，09:48:05 首次整体审查通过。09:54:42 已完成直接编译、MySQL 和双节点 Chromium 单据回归，约 13 分钟，含并行打包和等待。首次类型检查发现动态载荷与接口类型不相容，回到模板修改并重新生成。类型断言仍依赖发布契约校验和服务端校验。此处为单次本地自动化开发经过时间，已有缓存与两份参考定义，未包含需求沟通、上线、人工验收和长期维护。

## 验收与后续

[数据库用例](../../ruoyi-modules/ruoyi-system/src/test/java/org/dromara/erp/booking/BookingTest.java) 覆盖幂等重试、同键异参、非本人访问、未知会议室代码、无引擎时阻断提交、相邻时段和多行回滚。[浏览器用例](../../script/e2e/booking.spec.mjs) 使用两张不同版本的单据，各含一个独立会议室和同一间培训室。默认版从 1 切到 2 再回退到 1。两个节点分别收到批准请求，只有一张成功。失败方可以沿原待办继续批准。该测试只证明指定竞争条件下的一致性，未做吞吐量或长时间压力测试。

### 2026-12-20 执行结果

- `./dev.ps1 review` 通过。19 个直接生成目标无漂移。两仓 `git diff --check` 通过。
- `npm.cmd test --prefix script/definition` 103 项通过。包含空目录重复生成、标准页动作绑定及阻止结构化借还命令误用标准页。
- `./dev.ps1 verify changed -Offline -UiRoot $ui -MySqlHome $mysql` 通过。基线 16 项、Java 42 项及生成模板 1 项、OpenAPI 工具 13 项通过，vue-tsc 和生产构建通过。
- 隔离副本执行 `./mvnw.cmd -o -pl ruoyi-admin -am package -DskipTests -Dpilot.classifier=e2e` 后复用同一运行包。使用 `./script/e2e/run.ps1 -UiRoot $ui -MySqlHome $mysql -RedisHome $redis -Offline -Cluster -ReusePackage`，先附加 `-DocumentsOnly` 通过 Chromium 9 项，再补充操作历史断言、逐浏览器隔离日期，附加 `-MultiBrowser` 运行全矩阵。WebKit、Firefox、Chromium 各 26 项，合计 78 项通过，跳过、意外失败、不稳定均为零。三个浏览器的 MySQL 业务、成员和审计核对均通过。两轮有重叠，不相加。变量分别指向前端根目录、本机 MySQL 与 Redis 工具目录。
- 完整矩阵 Playwright 计时 584 秒，另含节点启动、夹具和收尾。10:05:17 完成矩阵和数据库检查。从开工到全矩阵验收约 23 分 39 秒，含文档与等待。未做生产迁移或真实用户验收。

### 下一阶段建议

建议下一阶段 M6.3 优先降低原生服务和配置的重复成本。以三单相同字段的声明次数、接入改动文件、手写运行代码、回归耗时为基准。先对三单逐项比对版本读取、数据范围、节点授权、乐观锁、历史和回执，抽取已证实一致的事务步骤，保留授权策略和独立领域处理器。预约资源占用、借还累计禁止合并成通用脚本。其次处理共享表依赖 V004 领用迁移、绑定与契约重复录入。并行验证空库安装和已有库升级，历史发布不能被原地覆盖。若公共接口需要判断业务名，或无法保留原来的事务失败语义，应撤回该抽象。暂缓新 Agent、可视化流程设计器和任意规则语言。
