# v1.0.0 配套版本与验收记录

[返回开发入口](AI-BASELINE.md) · [模块清单](ruoyi-modules/ruoyi-system/BASELINE.md) · [验收环境](script/e2e/README.md)

## 如何定位代码

两个仓库的发布点均为 `ai-agent-baseline-v1.0.0`。后端标签包含本清单，前端标签对应下表的前端提交。分支会继续前进，复现第一版时按标签定位。仅在拥有这两个标签的仓库中执行下列命令。

| 仓库 | 上游起点 | 基线代码提交 | 范围 |
| --- | --- | --- | --- |
| RuoYi-Vue-Plus | `835246ebe` | `4b64ff537` | 四个业务分包、两个公开服务、三份迁移、业务回归和权限约束 |
| RuoYi-Vue-Plus | 同上 | `5f3823569` | 业务分包生成模板、传统布局兼容及样例编译 |
| RuoYi-Vue-Plus | 同上 | `05e2d06e8` | Springdoc 导出、契约与 SHA-256 快照、客户端生成与测试 |
| RuoYi-Vue-Plus | 同上 | `66934612d` | dev.ps1、隔离环境、角色数据、三引擎与双节点验收 |
| plus-ui | `8f681f3` | `5e2e54dcc412e32e23eaadaa83f1a7ad76310eea` | 试点页面、适配层及生成物，生成器入口、SSE 生命周期和前端协作约定 |

```powershell
$tag = 'ai-agent-baseline-v1.0.0'
git rev-parse "$tag^{commit}"
git -C ../plus-ui rev-parse "$tag^{commit}"
git diff --stat 835246ebe $tag
git -C ../plus-ui diff --stat 8f681f3 $tag
```

如需在不打扰当前开发的情况下复查第一版，选择尚不存在的两个同级工作目录，分别建立分离工作树。完成后按[首次准备步骤](AI-BASELINE.md)安装依赖。

```powershell
git worktree add --detach ../baseline-v1/RuoYi-Vue-Plus ai-agent-baseline-v1.0.0
git -C ../plus-ui worktree add --detach ../baseline-v1/plus-ui ai-agent-baseline-v1.0.0
```

## 接口与数据

| 业务名 | HTTP 操作数 | 主要约束 |
| --- | ---: | --- |
| serial | 4 | 列表、预览、新增、修改。实际取号通过内部服务完成 |
| category | 4 | 列表、新增、修改、删除。保护父子关系和同类型约束 |
| userGroup | 4 | 列表、新增、修改、删除。只维护可见成员，保留隐藏成员 |
| dataChange | 1 | 分页查询。审计写入与对应业务共享事务 |

[四份契约快照](openapi/system)对应前端四组 generated/api.ts 和 generated/types.ts。发布时按 [001 → 002 → 003](script/sql/update/README-foundation.md) 执行尚未部署的迁移，核对菜单授权。迁移没有自动版本跟踪。script/e2e/roles.sql 仅供一次性测试库使用。

## 2026-12-18 验收记录

验证环境采用 Windows、PowerShell 7、JDK 21、Node 24、MySQL 8.4、Redis 7.4 和 Playwright 1.66.1。执行 `./dev.ps1 verify all -WithMatrix`，本机使用已缓存的 Maven 依赖并额外传入 -Offline、-MySqlHome 和 -RedisHome。

| 验收层 | 实测结果 |
| --- | --- |
| Java | 11 个业务测试、4 个结构与权限检查、1 个 OpenAPI 导出和 1 个模板测试通过 |
| 前后端契约 | 13 个操作对应的快照、客户端与哈希一致，10 个生成器测试通过 |
| 前端 | 模板样例和实际页面类型检查、生产构建通过 |
| 浏览器 | Edge、Firefox、WebKit 各 17 项，合计 51 次。每组包含 4 个管理员试点、11 个权限用例、1 个生命周期用例、1 个双节点断流用例 |
| 数据回查 | 按引擎核对保留的成员关系及唯一可见成员的审计差异 |

本次统一命令退出码为 0，17 项 Java、10 项生成器和 51 次浏览器执行均通过，浏览器阶段耗时约 3.9 分钟。三个引擎的成员关系和审计差异回查均通过。另从两端 Git 对象核对了 4 份契约与 8 份客户端文件的 SHA-256，全部匹配。

验收报告由本地命令生成，位置为 script/e2e/playwright-report/index.html。新运行会更新报告。测试依赖、报告、截图、运行日志及临时口令均不入库。

## 边界

- 范围限于四个试点。存量模块继续使用原有目录。新模块需登记到生成、导出和测试清单。
- 业务测试使用临时 MySQL，模板测试固定使用 H2。生产构建单独验证。浏览器测试使用 development 环境变量构建的隔离预览，临时实例关闭图形验证码。
- WebKit 代表该引擎的自动化覆盖。真实 Safari、移动端、外部单点登录和生产集群容灾仍需独立验证。
- 双 JVM 共享同机 MySQL 和 Redis。测试中断现有 SSE 流并核对自动重连后的新消息，未验证停机补发或跨主机容灾。
