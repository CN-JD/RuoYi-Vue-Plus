# v1.2.0 本地验收记录

在两端 6.X-AI 工作区验证，后端起点 a801b00a1，前端起点 192e8c2。没有修改生产业务源码、迁移 SQL 和生成客户端。四个试点为流水号、统一分类、用户组、数据变更日志。

| 验证 | 实际结果 |
| --- | --- |
| Skill Creator quick_validate | 后端 13 个、前端 1 个通过格式检查 |
| ./dev.ps1 verify baseline | 最终 16 项通过，含路径推荐、历史差异、会话恢复、跨工作树认领和规则负例 |
| ./dev.ps1 verify all -WithMatrix -Offline | 隔离 MySQL、Redis。系统 16 项、模板 1 项、OpenAPI 客户端 10 项通过，生成页面和实际页面类型检查、生产构建通过 |
| Playwright | WebKit、Firefox、Edge 各 17 项，共 51 项通过。覆盖真实登录、权限和成员范围、跨节点 SSE 与重连，三个引擎的成员关系和审计差集回查全部通过 |
| ./dev.ps1 verify changed -BaseRef ai-agent-baseline-v1.1.0 -Offline | 因公共工程文件变化回退全量，使用 H2，四模块、模板、契约、类型与构建通过 |
| 双仓 CI | 两份工作流通过 actionlint 1.7.9。两个方向的 -CheckOnly 均通过，错误 SHA 配对被拒绝。使用本地缓存归档验证了 MySQL 和 Redis 摘要、解压及 doctor -WithMatrix |

完整矩阵启动后补充了交接命令、跨工作树检查、技能推荐和上下文恢复用例，工程检查最终单独复跑。浏览器报告在 script/e2e/playwright-report/index.html。环境准备和命令见[自动化指南](automation.md)。

本次未在 GitHub 托管运行器执行，网络下载、事件触发和定时调度仍需远端确认。技能推荐用例验证路径规则，未测模型实际选用准确率。部署验证限于本机双 JVM。
