# M5 AI 辅助创建与发布演练

2026-12-19 · [主线](platform-roadmap.md) · [M4 发布手册](build-and-release.md) · [命令行工具](../../script/definition/creation/cli.mjs) · [离线验证](../../script/definition/creation/creation.test.mjs)

## 本次交付

以已审核的领用 V1 为模板，用自然语言生成可编辑的字段、列与摘要顺序、动作清单、固定流转目标、批准意见约束和测试草稿。编译器合并已有数据源、权限、不可写字段、动作绑定和事务约束，产出完整统一业务定义及其视图和流程投影。已有模型、数据和服务复用。未生成新表、控制器或任意执行脚本。用户仅确认领用 V2 规则用于隔离演练。没有发布到生产。

| 证据 | 路径 |
| --- | --- |
| 首轮遗漏和澄清复测 | [首轮问题](../../script/definition/creation/requisition/ask.json) · [领用问题和答复](../../script/definition/creation/supply/context.json) · [借还问题和答复](../../script/definition/creation/loan/context.json) |
| 原始领用结果 | [表单与测试](../../script/definition/creation/supply/draft.json) · [流转](../../script/definition/creation/supply/flow-result.json) · [二次修订](../../script/definition/creation/supply/revision.json) |
| 领用可编辑输入 | [proposal.json](../../script/definition/creation/supply/proposal.json) · [隔离审核记录](../../script/definition/creation/supply/approval.json) |
| 审核后领用产物 | [完整定义](../../script/definition/creation/supply/c6c904c76ab69acb7cab7ee73798ad92683837539749c3aa26f42c042371c7ef/definition.json) · [表单投影](../../script/definition/creation/supply/c6c904c76ab69acb7cab7ee73798ad92683837539749c3aa26f42c042371c7ef/view.json) · [流程](../../script/definition/creation/supply/c6c904c76ab69acb7cab7ee73798ad92683837539749c3aa26f42c042371c7ef/flow.json) · [测试](../../script/definition/creation/supply/c6c904c76ab69acb7cab7ee73798ad92683837539749c3aa26f42c042371c7ef/tests.json) · [差异](../../script/definition/creation/supply/c6c904c76ab69acb7cab7ee73798ad92683837539749c3aa26f42c042371c7ef/changes.json) |
| 借还反例 | [原始草稿](../../script/definition/creation/loan/draft.json) · [修订记录](../../script/definition/creation/loan/revision.json) · [编辑后输入](../../script/definition/creation/loan/proposal.json) · [阻断原因](../../script/definition/creation/loan/652db9329cc66db68811687a641bc371e87b6984ba547625f43ad123c8ed7373/blockers.json) |

## 真实模型和修订成本

项目本地网关 127.0.0.1:7863 本次拒绝连接。改用本地 Qwen3-1.7B-Q8_0 GGUF，文件 SHA-256 为 061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a。使用 wllama 4.1.0、Edge CPU 6 线程、上下文 3072、关闭思考、温度 0、seed 42 和 JSON Schema 约束。首轮通过临时本机适配器推理，内置离线运行器另行复测澄清。样例仅用合成需求，澄清答复按 M4 与借还约束准备，用户确认的是领用规则和隔离范围。以下为单次调用耗时，不能推算普遍命中率。

| 样例 | 澄清 | 初稿 | 固定流转 | 模型修订 | 人工核对 |
| --- | ---: | ---: | ---: | ---: | --- |
| 领用 | 7.7 秒 | 34.8 秒 | 12.2 秒 | 40.8 秒 | 1 次反馈，保留前 3 条，删除重复批准与错误撤回，重写 2 条拒绝用例 |
| 借还 | 9.0 秒 | 27.5 秒 | 7.4 秒 | 52.9 秒 | 1 次反馈，保留新增、提交和借出，修正批准、部分归还、超还、并发和结清用例 |

额外首次开放式澄清耗时 11.0 秒，模型问了日期格式等问题，遗漏全部三个关键决策。改为按业务提示后覆盖摘要顺序、按钮文案和意见规则。内置运行器复测耗时 16.1 秒，问题一致。合计留存 10 份推理记录。未计人工工时。

- 领用初稿漏改摘要与按钮，修订后两项正确。模型误把空白意见、自审拒绝理解为正常驳回。校正为批准请求失败且状态、历史不变。固定目标六项正确，编辑保留原状态由模板负责。
- 借还固定目标四项正确，测试文本却把批准与借出合并，又发明 RECEIVED 状态。最终测试要求批准无借出流水、逐行累计、超还拒绝、同版本争用及全单结清。部分归还与结清依赖原生事务返回的结果，模型无权指定。该样例始终阻断发布。
- 测试草稿是待核对的文字场景与状态断言。关键词检查仅能发现部分矛盾，不能代替人工评审。实际执行的是独立的定义、Java、SQLite 和浏览器回归，未将模型文本作为代码运行。

## 复验与使用

从后端根目录运行，需两仓并排。已归档样例可完全离线检查。测试会重放真实输出，核对审核记录，调用 M4 在空目录构建并比对产物。

```powershell
./script/definition/verify.ps1
$cli = 'script/definition/creation/cli.mjs'
node $cli review script/definition/creation/supply
node $cli review script/definition/creation/loan
```

review 输出聊天记录之外可单独审查的 JSON，返回 0 表示可继续审核，2 表示存在阻断。语法错误、重复键、未知属性、未答问题及校验失败返回非零。若重新试验，请用全新的工作目录，保留旧证据。

真实调用二选一。可设置 M5_ENDPOINT、M5_MODEL、M5_KEY 和 M5_SCHEMA=1 指向本机兼容网关。也可设置以下本地参数，使用已有 GGUF 文件和可选独立依赖，避免变更生产前端。

```powershell
npm.cmd ci --prefix script/e2e --ignore-scripts --no-audit --no-fund
$env:M5_WLLAMA = Join-Path $env:TEMP 'm5-wasm'
npm.cmd install --prefix $env:M5_WLLAMA --ignore-scripts --no-audit --no-fund @wllama/wllama@4.1.0
$env:M5_GGUF = '<模型文件绝对路径>'
$env:M5_MODEL = 'Qwen3-1.7B-Q8_0'
$work = Join-Path $env:TEMP ('creation-' + [guid]::NewGuid())
node $cli ask $work requisition
# 可追加 UTF-8 需求文件路径。逐项填写 context.json 的 answers，必要时人工补问。
node $cli draft $work
node $cli flow $work
# 可选用 revise $work <反馈文件> 生成修订，此时下行最后一个参数改为 revision。
node $cli compose $work draft
# 编辑 proposal.json，保留原始模型记录。
node $cli review $work
```

经办人核对语义、权限及负例后，用审阅时的摘要和实际审核人登记。以下仅供重新取得确认的隔离试验。审批文件是本地记录，没有实现独立身份认证或多人签批。审批后改动需求、答复、测试或绑定版本，旧摘要即失效。

```powershell
node $cli approve $work <已审摘要> <审核人>
node $cli stage $work (Join-Path $work 'staged')
```

stage 只生成隔离制品，未开放自动部署。生成内容与 M4 归档逐份比对。若计划新版本，可在 context.json 指定 candidateVersion，如 0.3.0。兼容变化导出 candidate.json，通过 M4 追加版本、评审与构建后重新提交审核。数据源、权限、模型与事务变化需回到对应里程碑。不能通过改写旧版本或批准记录强行放行。

## 验收记录

- ./script/definition/verify.ps1 共 97/97，包含 7 项 M5 离线用例。已核对审核后改稿、未确认、错用生产范围、非法字段、错误流转、无效测试及新增版本候选。./dev.ps1 review 和双仓 git diff --check 通过。
- 原工作区 ./dev.ps1 verify changed -Offline 中领用 16/16，系统模块复现 CategoryBo 转换器缺失，整体失败。同一份应用源码排除已有 target，指定真实前端根目录执行 ./dev.ps1 verify all -Offline -UiRoot $ui，通过 H2、契约、模板、前端类型及生产构建。
- 模型停止后，使用已审核 stage 输出核对前端归档，后端打包使用生成的 definitions.json。首次 Maven Wrapper 启动被拒，先核对 M4 测试包中的四份资源并使用该包验证。重试成功后在隔离目录执行 ./script/e2e/run.ps1 -UiRoot $ui -MySqlHome $mysql -RedisHome $redis -Offline -Cluster -DocumentsOnly，重新打包并核对 JAR 内定义与最终构建一致。双节点 Chromium 5/5，MySQL 回查通过。覆盖 V1 → V2 → V1、旧单办理、新版意见必填、提交、撤回、驳回、重放、冲突和审计。未重新运行 Firefox 和 WebKit，未修改生产数据库或实际发布指针。
