# 物品领用助手 P0 使用和部署

入口在「物品领用申请 → 新增申请」。仅新增时展示，编辑已有单据、查看和审批保持原页面。先按[单据部署说明](../../script/sql/update/README-requisition.md)检查现有业务。本次无需新表、迁移、菜单或单独分配助手权限。

## 上线顺序

1. 配套发布后端、OpenAPI 快照和 plus-ui。先部署后端，再部署前端。默认不开助手。
2. 在所有后端实例的运行配置中设置以下属性，重启后重新打开新增弹窗。users 的值应替换为获准试点的真实用户 ID，多个 ID 用英文逗号隔开。空字符串表示所有同时持有 erp:requisition:list 与 erp:requisition:add 权限的用户。
3. 用申请人与同部门审批人完成下方验收，核对正式写入仍走 ERP。关闭 enabled 并重启即可停用，不影响旧单据。

```yaml
erp:
  requisition:
    assistant:
      enabled: true
      users: "21,22"
```

也可在启动后端的 PowerShell 会话内设置 `$env:ERP_REQUISITION_ASSISTANT_ENABLED = 'true'` 和 `$env:ERP_REQUISITION_ASSISTANT_USERS = '21,22'`。GET /erp/requisition/assistant/enabled 返回本账号是否可用。POST /erp/requisition/assistant/preview 每用户每分钟最多 10 次，沿用 Redis 限流。页面预览不会占用单号、创建草稿或自动提交。

## 本地规则与可选模型

本地规则可独立完成多行领用、改量、累加、删除和事由变更。物品限定为当前 OFFICE 目录。中文数词无法确定时改用阿拉伯数字。只有无法识别的片段才会触发可选模型，启用后会向指定服务发送本轮完整文本（可能包含事由），不会发送表单快照、历史或会话令牌。接入前确认组织允许该服务处理输入，检查代理和服务商的日志留存设置。

| 后端属性 | 用途 |
|---|---|
| ai.extraction.enabled | 默认 false。仅在配置了获准的服务后打开 |
| ai.extraction.endpoint | 完整 Chat Completions URL，HTTPS 或本机 http://127.0.0.1，须支持 JSON 对象响应 |
| ai.extraction.model | 服务端支持的模型名 |
| ai.extraction.key | 通过部署环境 AI_EXTRACTION_KEY 注入，不写仓库或页面。无认证的本地测试端点可留空 |
| ai.extraction.timeout-ms | 默认 4000，限制 500 至 10000 |

每次最多一次模型请求，每实例最多四个并发请求。供应商预算上限在提供方配置。不可用、超时、非 JSON 或原文无法复原时沿用本地结果，提示用户核对。模型没有写入工具。若需完全禁用外发，关闭 ai.extraction.enabled 并重启。未接入库存、出库、通知或自动审批。

## 烟雾验收

1. 输入“培训用，领两包A4打印纸和十支黑色签字笔”，预览后确认两行，再采纳。
2. 输入“笔改成12支，再加三个蓝色文件夹”，检查差异。撤销应恢复纸两包、笔十支。继续输入“笔再加两支”并采纳。
3. 单独测试“一箱纸”，应提示按包填写。放弃预览可直接手工填单。部分采纳后逐条核对未解决项，处理后再保存。
4. 点击保存草稿，核对 DRAFT 和真实单号。本人提交后为 PENDING。另一位有权限的同部门 ERP_APPROVER 成员批准，申请人回看 APPROVED 及三条历史。批准只结束申请。
5. 关闭助手后手工新增、编辑、提交、撤回、驳回重提和审批均可继续。请求结果不明先回查原单，同一请求原样重试，勿重复创建。

## 复用与扩展

业务侧负责定义任务标识、可用标签、原文覆盖校验和领域动作。ruoyi-api 的 StructuredExtractionService 仅提取带标签的原文片段，ruoyi-ai 实现供应商访问。第二个业务可以复用这两个模块，保留自己的校验器、表单与执行链。新增模型任务需测试未知标签、漏项、改写数字和超时。详见[技术设计](requisition-assistant.md)。

从后端根目录运行 `./dev.ps1 verify requisition` 和 `./dev.ps1 verify all -WithMatrix`。模型 HTTP 适配器另用 `./mvnw.cmd -pl ruoyi-modules/ruoyi-ai -am test -Dtest=ChatExtractionServiceTest "-Dsurefire.failIfNoSpecifiedTests=false"` 验证，测试服务仅监听本机回环地址。
