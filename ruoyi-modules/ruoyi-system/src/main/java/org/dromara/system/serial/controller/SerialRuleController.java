package org.dromara.system.serial.controller;

import cn.dev33.satoken.annotation.SaCheckPermission;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.core.domain.R;
import org.dromara.common.log.annotation.Log;
import org.dromara.common.log.enums.BusinessType;
import org.dromara.common.redis.annotation.RepeatSubmit;
import org.dromara.common.satoken.utils.LoginHelper;
import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.system.serial.domain.bo.SerialRuleBo;
import org.dromara.system.serial.domain.vo.SerialRuleVo;
import org.dromara.system.serial.service.ISerialRuleService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/system/serial")
@RequiredArgsConstructor
public class SerialRuleController {
    private final ISerialRuleService service;

    @Operation(operationId = "listSerialRule")
    @SaCheckPermission("system:serial:list")
    @GetMapping("/list")
    public R<PageResult<SerialRuleVo>> list(@RequestParam(required = false) String keyword, PageQuery query) {
        return R.ok(service.queryPageList(keyword, query));
    }

    @Operation(operationId = "previewSerialRule")
    @SaCheckPermission("system:serial:list")
    @PostMapping("/preview")
    public R<String> preview(@Valid @RequestBody SerialRuleBo bo) {
        return R.data(service.preview(bo));
    }

    @Operation(operationId = "addSerialRule")
    @SaCheckPermission("system:serial:add")
    @PostMapping
    @Log(title = "流水号规则", businessType = BusinessType.INSERT)
    @RepeatSubmit
    public R<Void> add(@Valid @RequestBody SerialRuleBo bo) {
        service.insertByBo(bo, LoginHelper.getUsername());
        return R.ok();
    }

    @Operation(operationId = "editSerialRule")
    @SaCheckPermission("system:serial:edit")
    @PutMapping
    @Log(title = "流水号规则", businessType = BusinessType.UPDATE)
    @RepeatSubmit
    public R<Void> edit(@Valid @RequestBody SerialRuleBo bo) {
        service.updateByBo(bo, LoginHelper.getUsername());
        return R.ok();
    }
}
