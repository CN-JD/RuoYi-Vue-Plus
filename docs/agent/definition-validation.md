# M0.3 · 统一业务定义校验实验

[路线图](platform-roadmap.md) · [M0.2 样例](examples/requisition.application.json) · [字段与行为说明](requisition-definition.md) · [领用约束](examples/requisition.contract.json) · [可执行正反例](../../script/definition/check.test.mjs)

## 复现

在后端仓库根目录用 PowerShell 执行一条命令。实测 Node.js 24.15.0、npm 11.12.1。脚本在独立工具目录用锁文件恢复依赖，优先用本地缓存，首次缺包需要访问 npm。无需启动前端、Java 服务或数据库。

```powershell
./script/definition/verify.ps1
```

已安装依赖后，直接运行 `npm.cmd --prefix script/definition test` 可离线复验，包含 [M1 物理映射与差异校验](model-and-data.md)。借还实验需要内置 node:sqlite。检查单份候选定义时只替换第一个文件，第二个文件由可信调用方选定。

```powershell
node script/definition/check.mjs docs/agent/examples/requisition.application.json docs/agent/examples/requisition.contract.json
```

退出码 0 表示通过，1 表示发现非法定义或约束文件，2 表示参数或执行错误。失败时标准错误输出 JSON 数组。file 区分 definition 与 contract，path 是 JSON Pointer，空串代表文档根。语法错误附原文偏移。将申请人来源改为 input 可得到以下诊断。

```json
[
  {
    "file": "definition",
    "code": "PROTECTED",
    "path": "/entities/request/fields/applicantId/source",
    "message": "expected actor.id"
  }
]
```

## 校验边界

| 层次 | 负责的事实 | 取舍 |
|---|---|---|
| [原文读取](../../script/definition/check.mjs) | 严格 JSON、同一对象内解码后重复键 | 先用 jsonc-parser 读取语法树，避免 JSON.parse 覆盖前一个同名字段。不同实体可各有 id |
| [格式 0.2](../../script/definition/schema.mjs) | JSON Schema draft-07 描述必填项、类型、枚举、集合、谓词与条件结构 | 由 JS 组装标准 Schema 交 Ajv 校验。核心对象拒绝未知属性，扩展区允许具名对象。未知扩展内部语义未验证 |
| [语义检查](../../script/definition/semantics.mjs) | 引用、类型匹配、范围、策略循环、动作绑定、状态可达性及效果赋值 | 从所有创建动作开始遍历，$same 不产生新状态。允许有回路、多个终态及批准后继续办理。不判断角色组合能否实际满足 |
| [业务约束](examples/requisition.contract.json) | 可信应用标识、根实体、直接明细绑定与必须保留的系统字段来源 | 防止改写 source、替换实体或通过动作参数覆盖主表系统字段。来源必须和原生服务约束一致。约束文件与样例分开评审，不能从待校验定义自动推导 |

原文或结构不合法时停止后续语义检查。结构合法后可以同时报告多个问题。工具不导入 ERP 类、不访问数据库、不执行定义里的处理器。现阶段独立约束只描述原生服务掌握的部分不变量，存在与代码漂移的风险。后续可从受信任的服务契约生成约束并比对，不能把两份可随意同时改动的 JSON 当作授权机制。

## 实验结果

在 M0.2 原文件上运行 48 项测试，48 通过，0 跳过。负例基于每次重新解析的原样例产生，按错误码与路径断言。原文重复键测试直接修改字符串。以下列出关键观测。

| 变体 | 预期及实测 |
|---|---|
| 保持原样、去掉助手、整体改名、批准后再增加交付动作 | 均通过。改名同步更新独立约束，仅验证通用层未依赖这些名字 |
| 转义后重复 reason | DUPLICATE，定位到 /entities/request/fields/reason |
| 明细目录查询不存在 | REFERENCE，定位到 /entities/request/collections/items/catalog/query |
| 表单创建动作未知 | REFERENCE，定位到 /views/form/create |
| 提交只允许从驳回发起 | UNREACHABLE，待审和驳回即便互相连通也无法从创建进入，批准亦不可达 |
| 申请人、单号或单位快照改为输入，或改指向可写副本 | PROTECTED，定位到字段来源或实体引用 |
| 角色引用自己、缺少处理器、把审批效果写入申请人 | 分别报告 CYCLE、HANDLER、EFFECT |

**仍需运行时验证。** 外部权限、分组、处理器、目录和接口是否真实存在，幂等键与锁顺序是否生效，用户能否自审、事务能否回滚，均不能仅靠静态结果判断。E01–E06 和 G01–G05 继续以 [M0.1](requisition-behavior-map.md) 为准。当前没有把实验工具接入生产请求或发布流水线。

**交付度量。** 需求到预览、预览到验收用时未测。新增业务运行代码、生成业务文件、共享模块改动均为 0，新增独立校验工具及一份领用约束。用途长度调整只涉及字段约束，批准角色调整涉及 guard 及可见范围复核。静态检查可发现类型或引用错误，未实测存量单据和在途审批影响。

**[M0.4 复验](equipment-loan-review.md)。** 格式 0.2 增加非创建动作的 to.byOutcome。可信约束 outcomes 按动作列出合法返回值，校验器逐项检查遗漏、多余、目标引用和可达性。实际结果由业务事务计算。领用 48 项重新通过，借还 13 项通过。
