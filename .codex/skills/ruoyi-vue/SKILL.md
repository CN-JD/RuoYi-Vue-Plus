---
name: ruoyi-vue
description: 开发 plus-ui 页面、表单或手写 API 适配层时使用，核对类型与交互。
---

# 前端页面维护

1. 阅读[专项参考](../../../.codex/skills/ruoyi-plus-ai-coding/references/frontend.md)和[工程规范](../../../docs/agent/standards.md)，确认当前任务涉及的仓库和文件。
2. 阅读前端 AGENTS.md，追踪 src/views/system/userGroup/index.vue 到 src/api/system/userGroup 的调用。核对字典、重置、可见成员和空数组。
3. 将转换放在 generated 外。与角色矩阵核对按钮、请求和刷新后的结果，接口变动先走契约流程。
4. 从后端根目录执行 `./dev.ps1 verify userGroup -WithE2E`。示例中的业务名按目标替换。报告两端变更、验证结果和未覆盖项。
