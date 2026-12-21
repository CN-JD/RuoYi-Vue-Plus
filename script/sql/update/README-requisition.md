# 办公物品领用申请升级

新库按 [M6.3 安装说明](../../../docs/agent/m63.md) 的 install 清单部署。下文 V004、V005 适用于历史升级路径，两个路径不可叠加执行。

M4 在 004 完成后还需执行一次 [005](V20261219_005__document_release.sql)，再部署配套双仓。先备份并统计各状态、历史和回执数量。旧单统一绑定第 1 版。先确认全部节点可读取两版，再按照 [发布与回退手册](../../../docs/agent/build-and-release.md)切换新单版本。保留 005 表列和版本归档，禁止直接回滚到不识别定义版本的服务。

1. 备份目标数据库，按顺序应用 001 至 003。检查 004 使用的表名、菜单 ID 和预置编码无冲突，在 MySQL 8 环境执行一次 [004](V20261218_004__erp_requisition.sql)。脚本包含 DDL，失败后先核对已执行语句。不要直接重跑。
2. 确认 erp_requisition、erp_requisition_item、erp_document_history、erp_idempotency 已建立。检查 ERP_LY 规则、ERP_SUPPLY 下的 OFFICE 分类、ERP_APPROVER 用户组和 ERP 管理菜单。生产升级不导入浏览器测试账号。
3. 分配 ERP 目录及领用菜单。下表均省略权限前缀 `erp:requisition:`。重新登录验证生效。

| 角色 | 权限 | 附加条件 |
| --- | --- | --- |
| 申请 | list、query、history、add、edit、submit、withdraw、void | 维护本人单据 |
| 审批 | list、query、history、approve、reject | 加入启用的 ERP_APPROVER 组，与申请单部门相同，禁止自审 |
| 专项只读审计 | list、query、history、audit | 全域可见，单独授予，避免叠加写权限 |

升级后用两个不同账号验证一张草稿、提交和批准，核对一条主表、对应明细、三个历史版本和变更记录。出现异常先停写并撤销菜单入口，前后端同时回退。保留已产生的业务单据、请求记录与序号，恢复备份前先核对新增业务数据。
