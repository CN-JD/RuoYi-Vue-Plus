# 四个试点的 OpenAPI 客户端

在后端根目录运行 PowerShell 7。准备 JDK 21、Maven Wrapper 和已安装依赖的同级 plus-ui，验证环境使用 Node 24。可用 -UiRoot 指定其他前端目录，Maven 依赖已缓存时可加 -Offline。

| 命令 | 行为 |
| --- | --- |
| `./dev.ps1 diff api` | 从当前 Java 代码导出四个模块的契约，比较快照、客户端和哈希。存在差异或冲突时退出码非零 |
| `./dev.ps1 generate api` | 预检全部选中模块，更新有变化的快照、客户端和哈希，运行生成器测试与 vue-tsc |
| `./dev.ps1 verify api` | 结构、权限、契约、生成器测试及 vue-tsc，适合 CI，无需运行中的后端或数据库 |
| `./dev.ps1 verify all` | 加跑业务数据库测试、模板验证及生产构建 |

前三条命令可以把 api 换成 serial、category、userGroup、dataChange 之一。verify 加业务名会运行相应的数据库测试。diff 和 verify 只在构建目录输出报告。diff 比较工作区内的快照，生成后用两个仓库的 Git 差异审查变更。

## 文件归属

1. OpenApiExportTest 在隔离的 MVC 上下文中导入真实 Controller 和模拟 Service，使用 Springdoc 输出 OpenAPI 3.0 到 ruoyi-modules/ruoyi-system/target/openapi.json。导出时没有加载生产网关、登录、全局过滤器或数据库。
2. render.mjs 按 /system/业务名 分组，保留引用到的模型，排序属性、枚举、必填项和参数，去掉运行地址。后端 openapi/system/业务名/ 下签入 openapi.json 与 sha256.json。差异包含操作、参数、字段、必填性和约束，任何漂移都会阻止验证通过，兼容性由开发者评审。
3. plus-ui 的 src/api/system/业务名/generated/ 下签入 api.ts 和 types.ts。请求复用现有 request、AxiosPromise 和 PageResult。外层 index.ts 维护调用别名和新增或编辑分支，外层 types.ts 维护兼容导出。页面和这两个外层文件由开发者维护。
4. 两个仓库的改动一起评审、配套交付。生成后如果类型检查失败，检查手写适配层和页面，再执行验证。已写入的生成物会保留。

## 冲突处理

同步前按 LF 统一换行并校验 SHA-256。现有文件未登记、内容被手改或快照不一致时，整批停止写入。缺失的生成文件可以通过 generate 补齐。哈希用于检测意外改动，保留文件头也无法绕过检查。

查看 ruoyi-modules/ruoyi-system/target/openapi-report/diff.txt 和本次所选模块的候选文件。先备份手改，将业务逻辑迁到适配层、Java 契约或生成模板。核对版本后从 Git 恢复对应的受管文件和清单，再执行 generate。首次接入时先将同名手写文件移出生成目录。不要手工更新哈希，也不要直接覆盖业务代码。

## 扩展范围

- 为 Controller 方法声明稳定、唯一的 @Operation(operationId)，在 BO 上维护校验约束，在 VO 上明确 requiredProperties 和 nullable。可选与允许 null 分别建模。
- 支持四个试点使用的 GET、POST、PUT、DELETE、路径和查询参数、必填 JSON 请求体、HTTP 200 的 R<T>、列表及分页。模型支持命名引用、基本类型、数组和枚举。int64 默认映射为 number | string，明确落在 JS 安全整数范围时使用 number。
- 复杂联合类型、文件上传、非 JSON 响应等需先扩展渲染和测试。当前生成器不负责客户端运行时校验。请求映射测试通过替换 request 检查方法、URL、路径编码和参数，实际登录及网络链路另行联调。
- 接入新模块时按[接入清单](../../docs/agent/onboarding.md)登记模块。OpenApiExportTest 自动加载控制器及对应的模拟服务。额外依赖和 sync.test.mjs 的特殊请求用例需单独维护。先运行 diff，再生成并核对两端改动。
