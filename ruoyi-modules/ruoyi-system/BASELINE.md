# 按业务分包的开发基线

后端工作目录为 RuoYi-Vue-Plus，前端默认读取同级 plus-ui。保留既有 HTTP 路径、权限和 ruoyi-api 接口。四个业务包都在 src/main/java/org/dromara/system 下。

| 业务名 | Java 包 | 参考实现 | 重点回归 |
|---|---|---|---|
| serial | serial | SerialRule，单表分页和状态保护 | 独立取号事务、并发、已发号状态、首号预览 |
| category | category | Category，分类树 | 祖先、跨类型限制、移回根节点、删除保护 |
| userGroup | usergroup | UserGroup，多对多关联 | 成员可见范围、停用组、内部成员解析 |
| dataChange | datachange | DataChange，只读日志 | 强制加入业务事务、字段差异、过滤、回滚 |

## 命令

使用 PowerShell 7、JDK 21、Maven Wrapper 及已安装依赖的 plus-ui。首次构建需解析 Maven 依赖，已缓存时可加 -Offline。前端另有位置时传入 -UiRoot。

```powershell
./dev.ps1 diff api
./dev.ps1 generate api
./dev.ps1 verify api
./dev.ps1 verify serial
./dev.ps1 verify changed
./dev.ps1 verify system
./dev.ps1 verify gen
./dev.ps1 verify all
./dev.ps1 verify all -MySqlHome 'D:\tools\mysql-8.4'
./dev.ps1 verify permissions -MySqlHome 'D:\tools\mysql-8.4' -RedisHome 'D:\tools\redis'
./dev.ps1 verify e2e -MySqlHome 'D:\tools\mysql-8.4' -RedisHome 'D:\tools\redis'
./dev.ps1 verify all -WithE2E -MySqlHome 'D:\tools\mysql-8.4' -RedisHome 'D:\tools\redis'
./dev.ps1 verify browsers -MySqlHome 'D:\tools\mysql-8.4' -RedisHome 'D:\tools\redis'
./dev.ps1 verify cluster -MySqlHome 'D:\tools\mysql-8.4' -RedisHome 'D:\tools\redis'
./dev.ps1 verify all -WithMatrix -MySqlHome 'D:\tools\mysql-8.4' -RedisHome 'D:\tools\redis'
./dev.ps1 generate category
./dev.ps1 generate all
```

- [浏览器回归](../../script/e2e/README.md) 首次运行前执行 npm ci --prefix script/e2e。verify permissions 单跑角色、六种成员数据范围、跨角色合并与 SSE。verify e2e 同时运行管理员用例，使用临时 MySQL、Redis、真实后端和 plus-ui，登录后验证四个试点。verify all -WithE2E 可在完整工程检查后追加浏览器验证。
- verify 单业务会校验四个包的结构和权限、所选业务的数据库行为及前端模型，运行实际 UI 类型检查。dataChange 是共享依赖，修改它会联动其他三个业务。
- changed 使用两个仓库相对 HEAD 的改动和未跟踪文件。遇到公共文件、无法归类的改动或空变更时回退到 all。system 运行四个业务和契约测试。gen 检查模板生成物。all 包含 system、gen 和前端生产构建，范围限于本基线。
- 默认业务测试使用 H2 MySQL 模式。-MySqlHome 指向 Windows MySQL 8 解压根目录。脚本在临时目录初始化独立实例，使用本机随机端口、随机口令和每次测试独立的数据库，结束后关闭实例并清理数据。生成器测试固定从 H2 读取表结构。
- diff api 查看四个模块的契约差异。generate api 从 Springdoc 导出的 OpenAPI 更新后端快照和前端 generated/api.ts、generated/types.ts。verify api 检测漂移、运行生成器测试与前端类型检查。手写适配层、页面及冲突处理见 [OpenAPI 客户端说明](../../script/openapi/README.md)。
- generate all 或 generate gen 还会在 ruoyi-modules/ruoyi-gen/target/feature-baseline 下输出四套业务分包骨架及一套旧布局样例。Java 编译使用 JDK 和 Lombok，实际项目通过 Maven 运行 MapStruct 处理器。生成的 Vue 页面使用配套前端的依赖和类型声明校验。样例内的菜单 ID 仅供测试，禁止作为部署脚本。

## 开发新模块

1. 在代码生成器配置模块 system、业务名和包路径 org.dromara.system，点击“按业务分包”。包路径末尾的 .{business} 在生成时替换为小写业务名。普通路径继续沿用传统布局。确认主键类型，字符串业务主键在新增时输入，修改时锁定。
2. 以生成的 controller、domain、domain/bo、domain/vo、mapper、service、service/impl 为起点。默认 Entity 继承 BaseEntity，表需要 create_dept、create_by、create_time、update_by、update_time。关联表只有复合键时单独维护关系 Mapper。
3. 用 BO 限制可写字段，VO 限制响应。只读接口可用查询 BO。按业务裁剪生成的通用 CRUD、权限和页面。发号、可见成员差集、分类树校验和只读审计均为手写规则，不能由表结构推导。
4. 在 src/test/java/org/dromara/system 下按包编写测试，复用 support/FeatureDatabaseTest。用户范围由测试替身控制。MyBatis-Plus、MPJ 注入器、分页、自动填充、MapStruct 和 Spring 事务都会实际执行。按[接入清单](../../docs/agent/onboarding.md)登记 script/baseline/modules.json，按需补充业务专用契约校验。
5. 将增量 SQL、菜单和前端操作权限一起核对。执行生成并查看差异，运行验证命令。上线顺序与权限见 [部署说明](../../script/sql/update/README-foundation.md)。通过 verify all -WithE2E 验证管理员、非管理员及多角色组合的实际登录、操作与数据权限。verify all -WithMatrix 覆盖三引擎、双 JVM、跨节点 SSE 推送和断流重连，首次执行请先按浏览器回归说明安装引擎。图形验证码及生产高可用环境另行联调。
