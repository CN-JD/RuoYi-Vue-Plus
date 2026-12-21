# M2.1 动态表单引擎选型验证

2026-12-19 · [技术路线](platform-roadmap.md) · [M2 表单与列表](forms-and-lists.md) · [可执行实验](../../script/form-trial/)

## 结论

**继续使用 DocumentView，生产只维护这一套实现。** 统一业务定义持有字段、数据来源和写入约束，构建时投影出视图，Vue 和 Element Plus 渲染。AI 只提议受限的定义变更，预览后再由人确认。M2.1 没有将实验入口接入生产，也没有引入新的生产依赖。

原先倾向 FormCreate，预期它能替代大部分表单开发。实际替换后，它接管了日期和文本输入，复杂的物品目录、历史快照、行编辑及提交投影仍由项目实现。两个样例的表单体都很小，大部分复杂度在明细和业务语义。当前没有证据支持为此长期同步两套表单状态或组件协议。

## 实验设计与结果

从 [领用](examples/requisition.application.json) 与 [设备借还](examples/equipment-loan.application.json) 读取定义，沿用 [M2 投影](../../script/definition/view.mjs)。在独立 Vite 构建里加载相邻 plus-ui 的真实组件。四个适配器分别实际挂载，使用同一个 Element Plus、同一份模拟目录及草稿，复用 DocumentLines、makeDraft 和 projectSave。只比较表单体，关闭摘要。明细使用业务组件插槽或注册组件，没有比较各库原生子表或设计器。保存指投影到请求对象，本轮没有写库。

| 候选及实测版本 | 每轮通过 | JS gzip KiB | 1 行 ms | 50 行 ms | 100 行 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| [DocumentView](../../script/form-trial/engines/document.mjs) M2 | 11/11 | 310.2 | 30 / 30 | 88 / 67 | 148 / 111 |
| [FormCreate](../../script/form-trial/engines/formcreate.mjs) 3.3.6 | 11/11 | 354.8 | 30 / 30 | 65 / 65 | 109 / 109 |
| [Formily](../../script/form-trial/engines/formily.mjs) Core、Vue 2.3.6，Element Plus 1.1.0 | 11/11 | 363.9 | 29 / 29 | 69 / 65 | 113 / 112 |
| [json-render](../../script/form-trial/engines/jsonrender.mjs) Vue 0.24.0 | 11/11 | 353.3 | 30 / 30 | 64 / 64 | 105 / 113 |

Node 24.15.0，Vue 3.5.44，Element Plus 2.14.7，Edge 137.0.3296.16。按表格[正序](../../script/form-trial/results.json)和[倒序](../../script/form-trial/results-reverse.json)各跑一轮，斜线两侧分别是每轮 5 次中位数。计时从适配器创建至挂载后两个动画帧，排除数据准备、网络和构建。每次检查 DOM 和保存行数。JS 含共享依赖，排除 CSS，不能据此预测生产首屏增量。DocumentView 的 100 行结果波动较大，未定位原因，无法据此判定稳定性能优劣。

[浏览器断言](../../script/form-trial/run.mjs)覆盖下列 11 项。

- 四个布局逐一核对字段与表头顺序，实际填写并读取文本，领用日期保持正确。
- 两种业务各一次，修改主字段和行数量，保留原草稿重新挂载变序、改标签后的表单，核对输入显示与完整保存对象。未测焦点、撤销或跨版本迁移。
- 领用旧行显示 80g，上移、删除、改数量后保留长字符串 ID，仅提交允许字段。新行选择新版目录显示 90g，默认数量 1。
- 借用用途空白被拒绝，新增设备行手填数量且没有排序按钮。领用只读模式不暴露可编辑输入和行按钮，显示历史快照。
- 另在共享编译层拒绝脚本、状态替换、重复缺失列、归还流水混入、状态改名、标签嵌入标记共 6 个反例。借出、多次部分归还、累计和并发仍由原生服务负责，本轮只测申请表边界。见[反例评审](equipment-loan-review.md)。

## AI 能力边界

[四条指令与编译器](../../script/form-trial/plans.mjs)在已知字段目录下生成领用、调整领用、生成设备借用、调整设备列序。模型收到可用键和含义，输出完整字段、列排列。以下为领用修改的固定样例。

```json
{"fields":["reason","applyDate","items"],"columns":["lineNo","itemCode","quantity","specification","unit"]}
```

只允许每个既有键出现一次。额外实验允许仅对可编辑主字段给出短文本 labels，仅覆盖预览，未写回定义。当前编译器面向单明细表。扩展到多表前须明确表标识与字段作用域。禁止下发组件代码、任意表达式、动作、数据源和权限。校验失败保留原表单。

[真实调用记录](../../script/form-trial/evidence-ai.json)中，本地开发网关 cn:hy4flash-free 返回一份正确的领用布局，耗时 2962 ms，共 507 tokens。其余调用出现 HTTP 503 或连接被拒。四个引擎实际回放同一份模型输出，另外三份使用固定预期。唯一成功的请求沿用了原字段顺序，无法证明模型能理解复杂修改。没有测出各引擎原生 DSL 的生成准确率，也没有验证从零发现业务字段。

| 引擎 | 本次实际接入及后续代价 |
| --- | --- |
| DocumentView | 投影直接传给 DocumentForm，输入与明细共享草稿。新增控件需自己维护 FieldInput 及回归用例。 |
| FormCreate | 转成 rule，监听 modelValue 同步值，注册明细组件。首轮仅设 option.disabled 未满足只读检查，显式给输入设置 disabled 后通过。 |
| Formily | 构造 schema、void 明细和 FormProvider，通过 effects 同步值。需 Sass，安装出现 Vue 2 相关 peer 警告。复杂联动收益需单独实测。 |
| json-render | 建立 Form、Field、Lines 注册表，转换成 root 和 elements，由 Renderer 渲染。可借鉴组件白名单。输入、校验和明细仍依赖本地组件，未测流式生成。 |

决策先看业务正确性和 AI 变更可控性，两项均通过且共用约束。再看可替换性、维护、Element Plus 适配及性能。三个外部实现均能接入，但都要新增翻译和依赖。生态维护年限与复杂设计器收益没有可比实测，避免以主观打分制造精度。当前选型针对定义驱动的企业单据。

## 补充对照 · IBPS 动态表单

本地 ibps-admin-ui 使用 Vue 2.6.14 和 Element UI 2.15.10。定位为第五个功能参照，维持 DocumentView 选型。IBPS 覆盖从业务对象绑定到设计、运行、审批展示和版本恢复的工作流。当前 DocumentView 只覆盖其中一部分。跨 Vue 主版本直接复用还需要处理组件、事件、权限上下文及存量插件。下列路径相对该项目的 src/business/platform/form。

| 能力 | IBPS 源码证据 | 本项目取舍 |
| --- | --- | --- |
| 组件目录与布局 | constants/fieldTypes.js 定义分组、默认值、嵌套、子表及表单类型适用范围。可见 65 个静态键，含套件、分栏、步骤、页签、字典、选择器、附件、签名、审批历史及图表。部分受开关或表单类型限制 | DocumentView 当前主要覆盖基础输入和明细。优先给已有组件声明允许的字段类型、容器、数据源和只读展示，按实际需求扩展 |
| 可视化编排 | formbuilder/form-main 有拖拽容器。formbuilder/index.vue 的 checkFieldBo、handlePreviewForm、handleHistory、handleRollback 分别处理业务对象绑定检查、预览、历史和回填设计稿 | M4 做定义差异和回退，S04 保留设计器。回填设计稿与恢复已发布应用、历史单据分开验收 |
| 联动与权限 | formrender/dynamic-form/dynamic-form.vue 的 judgeFormRules、setFieldOptions、getPermissions 处理条件、隐藏必填冲突、普通字段、子表和审批意见。formrender/index.vue 有提交前后脚本钩子 | M3 对照角色、节点、字段及明细操作。先验证能否复用服务端已有权限，避免前端单独推导授权。需要联动时限定操作符及引用范围 |
| 两种子表 | dynamic-form-table.vue 支持增删、复制、移动、弹窗、导入导出、列设置与合计。public/config.js 开启 ENABLE_NEW_TABLE_FORM，mixins/bigTable.js 接入 VXE、编辑校验、行公式与联动，表尾复用 defaultSummaryMethod | 领用按目录多选回填、同物品去重、旧快照保留是更有价值的候选增强。复制行需去掉持久化 ID。大表按真实数据量再评估 |
| AI 创建 | 表单目录中未找到直接由大模型生成表单的明确入口。已见字段元数据和规则编辑能力 | M5 让 AI 与未来设计器共用受限组件目录和变更校验。控件能力声明应包含允许的属性、容器和数据绑定。脚本钩子不开放给模型 |

### 方法级实测

[复验脚本](../../script/form-trial/ibps.mjs)仅在运行时从指定的可信本地源码读取四个方法。用实际 Vue 2 和 Element UI 挂载最小表格，模拟选中行及基础工具函数。表名来自 M2 投影，输入为合成数据。未启动整个 IBPS 应用，未运行设计器、VXE 大表、登录、接口、后端事务或模型调用。不能纳入上表 11 项通过率或性能排名。

1. 领用两包 A4 纸和一支笔。handleMove 把笔移到首行，DOM 顺序正确，字符串 ID 9223372036854775701 保持不变。defaultSummaryMethod 表尾显示 3。**包和支不能作为同一计量单位合计**。领用应按单位分组或只显示明细行数。
2. 同一设备借 5 台，先还 2 台再还 1 台，合计 3。脚本将合计加本次归还量交给 compareByType，归还 2 台不超限，归还 3 台超限。分组、加法和上限由测试提供。两个客户端同时归还 2 台仍可能各自通过，M3/M6 需由服务端按借出行在事务内校验余量。
3. getFormData 排除了模拟标签、审批意见和表格辅助标签，返回 devices、purpose、status、movements。此方法收集页面值，不能据此推断服务端接受越权写入。保留本项目 projectSave 的输入白名单，借还流水只由专用动作写入。

在 script/form-trial 目录中使用已安装依赖的本地 IBPS 项目复验。

```powershell
node ibps.mjs 'D:\love\project\WorkSpace\YaChuangERP\YCProject\ibps3-ui\ibps-admin-ui'
```

## 复验与后续

本轮统一定义 83/83、verify baseline、review 通过。原工作区 verify changed -Offline 复现 M2 的 MapStruct 缺转换器错误，包括 CategoryBo 到 Category。按 [M2 隔离方式](forms-and-lists.md)复制同一份源码、排除已有 target 并指定实际前端目录，verify all -Offline 通过，包含 Maven 测试和前端生产构建。原目录的增量构建问题仍在。本次没有重跑 M2 全链路浏览器矩阵。

双仓并排，安装 Node、Edge 或 Playwright Chromium。从后端根目录运行以下命令。脚本只写 local-*.json，保留归档证据。

```powershell
./script/definition/verify.ps1
npm.cmd ci --prefix script/e2e --ignore-scripts --no-audit --no-fund
Set-Location script/form-trial
npm.cmd ci --ignore-scripts --no-audit --no-fund
$env:TRIAL_RUNS = '5'
node run.mjs
Copy-Item local-report.json local-forward.json
node run.mjs jsonrender formily formcreate document
```

可选运行 node live.mjs，使用开发配置或 AI_EXTRACTION_ENDPOINT、AI_EXTRACTION_MODEL、AI_EXTRACTION_KEY，仅连接本机 HTTP 网关，输出 local-live.json。默认回放读取 evidence-ai.json。复核新结果后可将整次运行对象追加到该数组，按任务取第一份正确结果。不要把固定样例算进模型命中率。

- M3 继续动作、权限与审计。此次生产手写模块、生成模块和共享模块增量均为 0，未计新业务交付工时。
- M5 扩大真实指令样本，分开统计网关可用率、合法率、语义正确率、人工修订次数与草稿保留。将变更绑定定义版本，经过差异审查、统一校验、预览、批准和构建再生效。在线办理不依赖模型。
- 若第二业务迫使通用组件出现业务分支或重复实现联动，回到 M2.1 用真实复杂联动比较 Formily。若需要可视化设计器，复测 FormCreate 的往返编辑。若 AI 需要跨表单组合说明、图表和操作面板，复测 json-render。若定义无法表达约束，先回到 M0/M1 修正。只在同一验收下有实际收益时替换，避免并存多套引擎。
