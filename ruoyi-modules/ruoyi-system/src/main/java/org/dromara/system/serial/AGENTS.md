# 流水号业务包

先读 [README.md](README.md) 和模块 [开发基线](../../../../../../../BASELINE.md)。核对 SerialRule、SerialRuleServiceImpl、SerialRuleMapper、SerialRuleTest 和 plus-ui 的 system/serial。

- 取号通过 ruoyi-api 的 SerialNumberService。管理 BO 不接受 lastPeriod 和 issuedValue。只有 advance 可以推进计数。
- 保留同一独立事务内按主键锁行、计算和写回的顺序。预览只计算本周期首号，不调用 next。
- 配置变更接入 IDataChangeService，实际取号不逐笔写配置变更日志。新增规则调整前先覆盖周期、并发和回滚边界。
- 从后端根目录执行 ./dev.ps1 verify serial。模板修改同时执行 ./dev.ps1 verify gen。
