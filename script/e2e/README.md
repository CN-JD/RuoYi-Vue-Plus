# 六个试点的浏览器回归

入口为后端根目录的 dev.ps1。每个用例在全新的浏览器上下文中通过登录表单认证，校验当前用户以及六个动态菜单组件各自的可见性，再访问前端路由。Playwright 观察浏览器发出的真实 HTTP 请求，检查 HTTP 状态、业务状态、列表回读和页面展示。测试不注入登录令牌，业务结果均来自真实后端。领用重试场景使用 Playwright 转发同一请求 20 次并中断首次响应，验证原请求号重试。

## 准备环境

使用 Windows、PowerShell 7.4 及以上、JDK 21、Node.js、Maven Wrapper 和已安装依赖的同级 plus-ui。验证环境为 Node 24、MySQL 8.4、Redis 7.4 和本机 Microsoft Edge、Playwright Firefox 和 WebKit。MySQL 目录中需有 bin/mysqld.exe、bin/mysql.exe、bin/mysqladmin.exe，Redis 目录中需有 redis-server.exe。

在后端根目录安装测试依赖。项目使用独立的 npm 锁文件，不改变 plus-ui 的依赖。

```powershell
npm ci --prefix script/e2e
$env:PILOT_MYSQL_HOME = 'D:\tools\mysql-8.4'
$env:PILOT_REDIS_HOME = 'D:\tools\redis'
./dev.ps1 verify permissions
./dev.ps1 verify e2e
./dev.ps1 verify all -WithE2E
./dev.ps1 verify all -WithCluster
./dev.ps1 verify all -WithCluster -BrowserWorkers 2
node script/e2e/node_modules/@playwright/test/cli.js install firefox webkit
./dev.ps1 verify browsers
./dev.ps1 verify cluster
./dev.ps1 verify all -WithMatrix
```

两个目录也可用 -MySqlHome 和 -RedisHome 传入。-UiRoot 指定其他前端位置。Maven 依赖已缓存时可加 -Offline。脚本优先使用标准安装路径的 Edge，其他环境提前运行以下命令安装 Playwright Chromium。

```powershell
node script/e2e/node_modules/@playwright/test/cli.js install chromium
```

## 浏览器和节点选择

| 命令 | 浏览器 | 后端进程数 | 浏览器用例数 |
| --- | --- | --- | --- |
| verify permissions | Edge 或 Chromium | 1 | 12 |
| verify e2e | Edge 或 Chromium | 1 | 29 |
| verify browsers | Chromium 系、Firefox、WebKit | 1 | 87 |
| verify cluster | Edge 或 Chromium | 2 | 30 |
| verify all -WithCluster | Edge 或 Chromium，包含前置工程验证 | 2 | 30 |
| verify changed -WithCluster | Edge 或 Chromium，前置工程验证按变更选择 | 2 | 30 |
| verify e2e -WithMatrix | Chromium 系、Firefox、WebKit | 2 | 90 |
| verify all -WithMatrix | 三引擎并包含前置工程验证 | 2 | 90 |

以上用例数按 M6.10 时的测试集统计。-WithCluster 与 -WithMatrix 互斥。单浏览器双节点保留全部跨节点测试及数据库终态检查，不能据此判断其他引擎的兼容性。Playwright 禁止 test.only，避免意外只跑部分用例。

三引擎按项目依次执行，Chromium 项目优先使用本机 Edge。Firefox 与 WebKit 使用 Playwright 配套版本。每个项目有独立的流水号、分类、用户组及成员维护编码，结束时按引擎分别回查 MySQL。运行 -WithMatrix 前请安装所有所需浏览器，缺少引擎时必须报错。

## 单浏览器并行

- 在 verify cluster、verify changed -WithCluster 或 verify all -WithCluster 后加 -BrowserWorkers 2。默认 1，可在资源有限或排查先后顺序时使用。-WithMatrix 保持原有三浏览器串行方式。
- 两组各有一台临时 MySQL、一台 Redis、两个后端节点和各自的预览端口与断流开关。四个后端 JVM 各有 1 GiB 堆上限，另需给数据库、前端构建和浏览器留出内存。复用本轮应用包和一次开发模式静态构建。端口和临时目录随测试释放。
- Playwright 自动分配整个测试文件，同一文件内仍顺序执行。新测试需自行准备数据，不能依赖另一文件先执行。操作全局发布或触发器的测试仍需在 finally 中恢复状态。并发前先用 --list 读取串行用例标识，结束后核对逐项一致，零跳过、零重试。数据库终态断言按实际分组查库。
- 并行日志在 ruoyi-admin/target/e2e/worker-0 和 worker-1，共用的 Vite 预览日志在 worker-1/preview.log。单份 playwright.json 记录每个结果的 parallelIndex。详见 [M6.10](../../docs/agent/m610.md)。

## 执行与隔离

- verify e2e 生成带 e2e 分类器的应用 JAR，启动临时 MySQL，依次导入 ry_vue、ry_workflow、ry_job、ry_ai、模块登记表的安装脚本与流程 SQL。每次运行重新生成临时登录口令和 BCrypt 哈希。最后载入 roles.sql，该文件只供测试脚本使用，禁止在日常库或生产库执行。
- Redis、后端和 Vite 使用本地回环地址、临时端口。Vite 使用 plus-ui 的 development 环境变量将静态资源构建到本次临时目录，并在回环地址提供预览。/dev-api 只转发到本次后端。测试后端关闭图形验证码和外部任务等服务，沿用实际账号密码认证、加密、权限和会话逻辑。
- 每次执行结束后清理测试进程与临时数据目录。同一执行组的用例共享临时库，并使用独立业务编码。不要并发使用同一工作区的构建与报告目录。
- verify all -WithE2E 先完成 Java、OpenAPI、生成模板、Vue 类型及生产构建验证，再另起隔离环境运行浏览器测试。默认 verify all 继续支持没有 Redis 和浏览器依赖的开发环境。

| 页面 | 关键断言 |
| --- | --- |
| 流水号管理 | 首号格式、预览后无已发序值、新增、编辑、刷新和按编码查询 |
| 统一分类 | 添加根节点和下级、父编码回读、编辑、刷新、按先子后父顺序删除 |
| 用户组 | 通过真实选人组件添加成员、长整型 ID 精度、重载后选中状态、停用和删除 |
| 办公设备借还 | 借用、审批、保管三账号，切版和回退、意见、借出、同版争用、重放与三次归还，核对余额、历史和 MySQL 流水。 |
| 办公物品领用申请 | 申请、审批和全域审计三个账号，明细增删和改序、撤回、驳回重提、批准、作废、并发冲突与丢失响应重试。每个引擎单独核对 MySQL 终态、版本、数量、历史、幂等和审计记录。 |
| 数据变更日志 | 通过流水号页面独立产生修改记录，按模块与编码筛选，核对旧值、新值、操作人和只读操作区 |

## 角色与成员范围

verify permissions 运行 11 个权限用例和 1 个 SSE 用例。verify e2e 在此基础上追加 4 个管理员用例。账号、角色和绑定均由临时库创建，表中权限只描述试点范围。

| 账号 | 流水号 | 分类 | 用户组 | 变更日志 |
| --- | --- | --- | --- | --- |
| admin | 全部 | 全部 | 全部 | 全局只读 |
| pilot_none | 无 | 无 | 无 | 无 |
| pilot_reader | 查 | 查 | 查 | 无 |
| pilot_audit | 无 | 无 | 无 | 全局只读 |
| pilot_multi | 查 | 查 | 查 | 全局只读 |
| pilot_editor、pilot_combined | 查增改 | 查增改 | 查增改删 | 无 |
| pilot_all、pilot_custom、pilot_tree、pilot_self、pilot_union | 无 | 无 | 查改 | 无 |

登录检查用户信息、功能权限和动态菜单。业务页检查有数据行时的按钮、接口响应与页面结果。用户组选人需要额外的 system:user:query。流水号预览复用 list 权限。后端 FeatureContractTest 按方法逐一核对权限注解，随 verify all 运行。

样本用户分布在本部门、子部门和外部部门，另有一个本部门停用成员。MATRIX_GROUP 供所有只读断言复用，MATRIX_EDIT_ 加引擎后缀专供差量维护。对照组成员和选人接口时仅比较固定的样本用户。

| 数据权限 | 预期可见样本 ID |
| --- | --- |
| 全部 | 9301 至 9305 |
| 自定部门 | 9303、9304、9305 |
| 本部门 | 9301 |
| 本部门及以下 | 9301、9302 |
| 仅本人 | 9304 |
| 本部门及以下或本人 | 9301、9302、9305 |

本项目用户查询中“本人”对应 create_by，按账号创建者判断。停用用户 9306 对所有角色隐藏。pilot_multi 的审计角色数据范围为全部，但未授权用户组查询，因此该账号仍只看到本部门成员。pilot_combined 的两个角色均授权用户组查询，取本部门和自定部门的并集。

部门维护员移除唯一可见成员后，删除组应被业务规则拒绝。浏览器结束后 run.ps1 直接查询临时 MySQL，确认保留 9302 至 9306 且审计仅记录成员 9301 的变化。

## SSE 生命周期

浏览器实际建立 SSE，刷新后检查新连接状态，并使用合成的 pagehide 和 pageshow 事件验证前进后退缓存的关闭与恢复分支。事件驱动真实连接，浏览器实际是否采用缓存由运行环境决定。日常用例出现 SSE 连接警告或未捕获的页面异常都会失败。

## 双节点和跨节点消息

run.ps1 从同一份 JAR 启动两个独立 JVM，使用各自的工作目录、日志和随机端口，共用本次测试的 Redis 与 MySQL。Vite 加载测试代理 cluster-proxy.mjs，普通 GET 请求走节点 A，登录及写入走节点 B。代理根据实际上游连接端口记录响应头 x-pilot-node。测试检查登录、用户信息、菜单、业务请求及数据回读的节点归属。

cluster.spec.mjs 通过现有通知公告页面在 B 发布公告。Redis 将广播送往持有浏览器 SSE 流的 A。断流前检查首条消息与页面通知。随后测试通过临时文件令代理结束流，浏览器保持原页面并自动重连至 B。此时公告写入改由 A 处理，浏览器再次核对消息和通知。测试检查两次打开、一次中断、接收节点顺序和两条标题的顺序。仅在主动断流窗口允许出现对应的连接警告。该测试不依赖新增的业务接口。

双节点回归模拟同一主机的应用集群。它覆盖连接中断和重连后的新消息，不涵盖离线消息补发、进程崩溃、跨主机网络或 Redis 主从切换。

## 故障定位

Playwright 报告位于 script/e2e/playwright-report/index.html，失败截图位于 script/e2e/test-results。两个后端的 backend-A.log、backend-B.log、预览服务的 preview.log 和 Redis 启动日志位于 ruoyi-admin/target/e2e。报告、日志和测试依赖均不入库。启动失败、SQL 失败或任一浏览器断言失败时命令会报错，测试不自动重试，连续环境故障时累计失败 4 项即停止。

本组测试覆盖临时管理员和非管理员、中文界面与三种浏览器引擎。图形验证码、外部单点登录、真实 Safari 与移动设备另行验证。
