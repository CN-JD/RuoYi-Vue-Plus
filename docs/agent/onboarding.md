# 标准模块接入清单

适用于 ruoyi-system 按业务分包的模块。接入前先按[任务单](task.md)写明范围和验收条件。参考流水号的并发、分类树、用户组关系和日志只读场景，选最接近的实现。

ERP 主从单据使用 document 模板时，按 [M6.1 单据生成手册](document-codegen.md) 维护接入配置、生成产物和领域扩展。

## 统一登记

在 [modules.source.json](../../script/baseline/modules.source.json) 追加一条记录，按 [M6.6 生成步骤](m66.md) 更新派生清单 modules.json。用已有用户组示例说明字段。

```json
{"key":"userGroup", "model":"UserGroup", "table":"sys_user_group", "template":"crud", "route":"/system/userGroup", "shared":false, "dependsOn":["dataChange"], "paged":false, "readOnly":false, "removable":true}
```

| 字段 | 用途 |
| --- | --- |
| key | 命令范围、API 路径、菜单组件、前端目录，转全小写得到 Java 包 |
| model | 实体名，派生 Controller、Mapper、I…Service、…ServiceImpl 和 …Test |
| table | 迁移建表名，供实体检查和生成器读取 |
| template | crud 或 tree，选择生成器模板 |
| route | 浏览器访问路径，可包含上级菜单，如 /system/log/dataChange |
| dependsOn | 直接依赖的登记模块，跨模块只调用其服务接口 |
| paged | 列表请求是否携带分页查询参数 |
| readOnly | 只读模块仅提供查询，拒绝写操作及对应权限 |
| removable | 是否提供删除操作及按钮 |
| shared | 为 true 时验证该模块联动全部已登记业务测试 |

version 与前端 .ai-baseline-version 同步升级。migrations 按版本递增，放入 script/sql/update 下的完整文件名。每份迁移仅登记一次。数据库夹具、模板编译、结构检查和浏览器建库共用顺序。

## 从骨架到验收

1. 评审业务规则、表和权限。按[业务参考](../../ruoyi-modules/ruoyi-system/BASELINE.md)在临时目录生成代码，核对 Java 包、菜单组件、前端页面和手写适配入口。建立对应业务测试。登记检查要求这些文件存在。
2. 运行 `./dev.ps1 verify baseline` 和 `./dev.ps1 verify gen`。核对版本、唯一性、菜单、模板编译。主 Mapper 与 Service 自动注册，附加关系 Mapper、外部依赖和历史数据准备在 FeatureDatabaseTest 显式处理。额外控制器依赖在 OpenApiExportTest 单独模拟。
3. 运行 `./dev.ps1 diff userGroup`，评审并按[契约说明](../../script/openapi/README.md)生成。新增独立请求断言，尤其核对分页、特殊动作、只读限制和路径编码。业务测试至少含成功、非法输入、权限边界和失败后的持久化状态。
4. 在 script/e2e/roles.sql、permissions.spec.mjs 和 pilots.spec.mjs 中补真实授权、拒绝访问及业务结果。登记表自动提供菜单遍历和访问路由。角色预期与业务断言独立编写，避免测试仅重复实现。
5. 运行 `./dev.ps1 verify userGroup` 和 `./dev.ps1 verify all -WithMatrix`，将示例业务名替换成实际 key。审阅两仓差异，按任务单记录迁移、验证结果和未覆盖项。

## ERP 主从单据

先读[单据基线](erp.md)。在登记表中设置 module 为 erp，template 为 document，填写 detailTable、foreignKey、actions 和 migration。检查 dependsOn 指向实际基础能力。将测试加入系统集成夹具，用真实增量脚本建表，覆盖完整保存、状态竞争、回滚与重放。同步更新双仓版本、权限角色、浏览器场景与数据库断言。
