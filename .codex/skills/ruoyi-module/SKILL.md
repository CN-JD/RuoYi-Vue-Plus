---
name: ruoyi-module
description: 接入系统模块或调整登记表、生成模板时使用，核对新包与兼容布局。
---

# 业务模块接入

1. 阅读[专项参考](../../../ruoyi-modules/ruoyi-system/BASELINE.md)和[工程规范](../../../docs/agent/standards.md)，确认当前任务涉及的仓库和文件。
2. 从 script/baseline/modules.json 推导类名、包、表、路由和测试名。先对照 serial 的包结构和 category 的树模板，模板入口在 ruoyi-modules/ruoyi-gen/src/main/resources/fm。
3. 在临时目录生成并比较文件，保留自定义校验。检查 FeatureTemplateTest 编译两类布局和保留字拒绝路径。
4. 从后端根目录执行 `./dev.ps1 verify gen`。示例中的业务名按目标替换。报告两端变更、验证结果和未覆盖项。
