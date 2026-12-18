---
name: ruoyi-permissions
description: 变更角色授权、成员可见范围或审计字段时使用，覆盖正反向权限场景。
---

# 角色与数据权限

1. 阅读[专项参考](../../../script/e2e/README.md)和[工程规范](../../../docs/agent/standards.md)，确认当前任务涉及的仓库和文件。
2. 从 roles.sql 和 permissions.spec.mjs 建立角色、菜单、动作、数据范围对照。区分列表权限、用户查询权限和实际成员范围。
3. 结合 UserGroupTest 核对不可见关系保留与审计差集。添加允许和拒绝断言，回查数据库，避免用管理员结果代替普通用户。
4. 从后端根目录执行 `./dev.ps1 verify permissions`。示例中的业务名按目标替换。报告两端变更、验证结果和未覆盖项。
