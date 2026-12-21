# P0.1.1 · 领用助手运行时选型实验

[结论和结果](../../docs/agent/requisition-framework-trial.md) · [测试语料](cases.mjs) · [统一提示词](prompt.txt) · [结果快照](scores.json)

这是单独的 Maven 实验，不挂入父工程。依赖版本对照后端根 POM。使用 Java 21、Node 24 和 Maven 3.9。每个 profile 独立编译和启动一个非 Web Spring Boot 应用上下文。包含项目的 MCP 客户端及服务端 starter，禁用实际 MCP 连接，不启动 ERP 或数据库。

| 实验 | 调用链 |
|---|---|
| Spring | Spring AI ChatClient → OpenAiChatModel |
| Scope | AgentScope Java ReActAgent → OpenAIChatModel |
| Alibaba | Spring AI Alibaba ReactAgent → Spring AI OpenAiChatModel |

## 复跑

在本目录运行。先检查本地网关是否可用、推理费用和数据去向。脚本读取开发配置 ai.extraction 的 endpoint、model、key，支持 AI_EXTRACTION_ENDPOINT、AI_EXTRACTION_MODEL、AI_EXTRACTION_KEY 环境变量覆盖。地址限定为 http://127.0.0.1:端口/v1/chat/completions。只向已配置的本机端点转发合成文本，网关可能转发给其上游。原始密钥不写入报告。不要把线上数据写入语料。

```powershell
$env:LAB_MVN = (Resolve-Path "$HOME/tools/apache-maven-3.9.9/bin/mvn.cmd").Path
node run.mjs --smoke
node run.mjs
node run.mjs --single
node run.mjs --tools
node run.mjs --replay
node run.mjs --budget
node score.mjs
```

可省略 LAB_MVN 使用 PATH 上的 mvn。依赖齐备后可追加 --offline，仅 Maven 离线，真实推理仍访问网关。设置 LAB_ONLY 为 Spring、Scope 或 Alibaba 可单独复测。默认模式先单发截图原句，再按固定顺序发十批、每批十条。--single 逐条测试其中十条，--tools 测试三个只读查询，--replay 用本机固定响应测量框架调用路径，无模型流量。每组启动独立 JVM，首次请求含延迟初始化。入口调用没有经过生产表单的预览服务。

## 如何读结果

--budget 单独把原先有任一框架空回复的第 2、3、4、7 批按 3200 输出令牌上限重测，主实验为 1600。属于事后针对性复测，不能代替盲测。该模式 correct 是完整匹配的批数，correctRows 是 40 条中严格命中的条数。

- 语料按 60 个可明确执行的候选、40 个应追问的输入设计。必须同时匹配三种物品数量及事由，或严格返回字符串 ASK。脚本对原始 JSON 判分，不剥离 Markdown，不把 ["ASK"] 当作 "ASK"。整批空回复或行数错误会影响该批十条。
- 测试只考察领用语义。未提供事由时允许空字符串，生产页面仍需补齐事由。重复品项、规格不符、直接审批等样例应追问。所有答案只传给评测器。
- 工具返回按 RequisitionServiceImpl 的三条内置物品制作的只读快照。测试要求实际调用一次并匹配返回代码和数量。调用次数取自 Java 方法计数器。未访问生产 API，不代表权限、跨节点恢复或真实业务事务验证。
- target 目录保存按框架和模式区分的 Maven 日志、返回与用量。先检查进程退出码、实际条数、HTTP 状态及 toolCalls，再读 scores.json。重跑 score.mjs 会更新仓库内的结果快照，建议在干净目录按完整顺序重跑，避免混用不同轮次。
- 正常网关请求超时 20 秒，Scope 的一次逻辑调用最多等待 45 秒。重复调用也计入开销。重放仅用于比较无推理的 HTTP 路径，按 35 次中后 30 次统计。真实时延包括网关排队及模型生成，不能从一轮数据推导长期 SLA。
