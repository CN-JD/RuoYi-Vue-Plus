# v1.3.0 自动化指南

所有命令从后端根目录运行，默认配对同级 plus-ui。其他目录用 -UiRoot。PowerShell 7.4+、Node 24、JDK 21 和首次安装见[基线入口](../../AI-BASELINE.md)。

## 开始与恢复

领用页面的视图生成与检查见 [M2 表单与列表](forms-and-lists.md)。修改统一定义后，从后端根目录执行 `./script/definition/verify.ps1` 和 `node script/definition/view.mjs --write`，同步交付前端的 `src/views/erp/requisition/view.json`。`./dev.ps1 review` 会核对生成结果与 OpenAPI 输入字段。

```powershell
./dev.ps1 context
./dev.ps1 doctor
./dev.ps1 doctor -WithMatrix
./dev.ps1 impact -BaseRef ai-agent-baseline-v1.1.0
./dev.ps1 impact -BaseRef HEAD -UiBaseRef origin/6.X-AI
```

context 与 impact 输出 JSON，供人和自动化读取。repos 含实际 SHA、比较起点、已暂存、已修改、未跟踪和参与分析的文件。context 加入配套版本、模块路由、本工作树的认领和入口。先对照 tasks 的起点与当前 HEAD，再按[协作指南](collaboration.md)检查认领。任务意图、复验结论和剩余风险用[任务单](task.md)交接。上下文不会读取文件正文、环境密钥或聊天记录。

doctor 检查工具版本、可执行文件和版本配对。普通模式允许缺少浏览器配套服务，-WithMatrix 要求 MySQL、Redis 和 Playwright CLI，使用环境变量 PILOT_MYSQL_HOME 和 PILOT_REDIS_HOME 或命令参数。浏览器是否能启动以实测为准。

## 本地迭代

[日常验证与编译隔离](m68.md) 记录了启用条件、实测与回归范围。首次执行 ./dev.ps1 verify daily 做全量核心验证。后续按上次成功时双仓工作文件的内容差异选择单据测试。失败后重新建立基线。修改业务实现仍须按 [M6.6](m66.md) 审核对应发布锁。正式交付保留 verify changed 和 verify all -WithMatrix。

## 范围选择

- 默认两个仓库均从 HEAD 起算。-BaseRef 同时应用于两端，-UiBaseRef 可覆盖前端。只比较后端历史时显式加 -UiBaseRef HEAD。基准必须能在对应仓库解析为提交。缺失时命令失败。
- 取基准到当前 HEAD 的净变化、暂存区、工作区和未跟踪文件的并集。移动文件按删除和新增处理。建议使用共同祖先作为分支比较起点。
- 根据 Java 业务包、OpenAPI 快照和前端 API、视图路径定位直接模块。先展开变更模块的使用方，再加入它们依赖的服务。用户组变化联测用户组和审计，审计变化联测所有登记模块。无变化和未知路径保守全量。单独改生成模板时验证生成器。
- impact.reasons 给出逐文件原因。verify changed 使用同一计划，还会验证跨模块结构、契约及类型。browsers 是额外浏览器建议，可显式选择 -WithE2E（单浏览器单节点）、-WithCluster（all 或 changed 下的单浏览器双节点）或 -WithMatrix（三浏览器双节点）。全量构建默认不启动数据库服务。
- skills 依据路径推荐，开发者仍需结合需求选择。依赖登记和路径分析无法自动推断运行时反射、动态菜单与全部业务语义。

## 自动规则与修复

```powershell
./dev.ps1 review
./dev.ps1 verify baseline
./dev.ps1 verify changed -BaseRef HEAD -UiBaseRef HEAD
./dev.ps1 verify all -WithCluster
./dev.ps1 verify all -WithCluster -BrowserWorkers 2
./dev.ps1 verify all -WithMatrix
```

每次 verify 都先校验登记表和 review。review 比对已发布 SQL 的 LF 规范化 SHA-256、版本文件顺序、业务包边界、Controller 权限、页面按钮、适配层和快照重渲染结果。源码规则按当前项目的命名、导入与模板写法检查，复杂表达式仍需人工复核。真实运行验证由 Java、OpenAPI 导出与 Playwright 完成。

- 数据库改动追加版本并登记，保留历史脚本。发布时仅向 script/baseline/released-sql.json 追加本次发布的校验值。CI 在已有历史清单时同时检查旧摘要。
- 生成文件漂移先执行 diff 并查明原因，再按[生成说明](../../script/openapi/README.md)处理。diff 和 generate 保留修复通道。首次接入先放入页面和适配入口，完成首次生成后运行 verify。
- 新模块依赖及行为见[接入清单](onboarding.md)。跨模块只使用声明的服务接口。手写页面走适配层，允许复用现有错误处理辅助函数。

## 双仓 GitHub Actions

两个仓库的 .github/workflows/agent-baseline.yml 分别监听 6.X-AI 的 push 和目标为该分支的 PR。Windows 托管运行器检出事件提交及配套仓库 6.X-AI，使用只读权限，记录双方实际 SHA。PR 使用 GitHub 的合并结果。手动运行可传 peer_ref，推荐填写完整提交号。后端另有 UTC 18:17 的每日矩阵，定时事件与手动入口需工作流存在于 GitHub 默认分支。

两端共享后端 script/ci/pair.ps1。先校验检出提交、版本、影响、规则，再用锁文件安装前端依赖并生成本地类型声明。常规执行 verify all，含 H2、Java、模板、契约、Vue 类型和生产构建。推送或 PR 命中单据及其依赖并需要浏览器回归、分析建议 matrix、定时运行或手动勾选 matrix 时，下载并校验固定版本的 MySQL、Redis，安装 Playwright 后运行完整矩阵。摘要保留配套 SHA 及测试计数。临时服务配置和登录信息不上传。

两个仓库分别提交，默认配对在同步窗口可能失败。等待两端分支均更新后重新运行，或手动指定配套 SHA。首次启用需两端都具备本版文件。分支保护、Actions 权限及默认分支由仓库管理员配置。

本地检查检出参数可以运行以下命令，-CheckOnly 会在安装依赖前结束。

```powershell
$backend = git rev-parse HEAD
$ui = git -C ../plus-ui rev-parse HEAD
./script/ci/pair.ps1 -Source backend -EventSha $backend -PeerSha $ui -CheckOnly
./script/ci/pair.ps1 -Source ui -EventSha $ui -PeerSha $backend -CheckOnly
```
