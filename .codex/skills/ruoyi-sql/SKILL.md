---
name: ruoyi-sql
description: 编写增量 SQL、变更菜单或准备数据库回退时使用，检查执行顺序和数据保护。
---

# 数据库迁移

1. 阅读[专项参考](../../../script/sql/update/README-foundation.md)和[工程规范](../../../docs/agent/standards.md)，确认当前任务涉及的仓库和文件。
2. 按登记表顺序读已有迁移，核对表、唯一约束、菜单 ID 和授权。分配新版本，同步 migrations。
3. 先验证已有数据再验证空库。涉及计数、历史和关系的迁移给出前置查询与回退条件。用隔离 MySQL 复核锁和实际 DDL。
4. 从后端根目录执行 `./dev.ps1 verify all -WithMatrix`。示例中的业务名按目标替换。报告两端变更、验证结果和未覆盖项。
