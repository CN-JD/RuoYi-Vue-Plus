package org.dromara.system.usergroup.controller;

import cn.dev33.satoken.annotation.SaCheckPermission;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.R;
import org.dromara.common.log.annotation.Log;
import org.dromara.common.log.enums.BusinessType;
import org.dromara.common.redis.annotation.RepeatSubmit;
import org.dromara.common.satoken.utils.LoginHelper;
import org.dromara.system.usergroup.domain.bo.UserGroupBo;
import org.dromara.system.usergroup.domain.vo.UserGroupVo;
import org.dromara.system.usergroup.service.IUserGroupService;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/system/userGroup")
@RequiredArgsConstructor
public class UserGroupController {
    private final IUserGroupService service;

    @Operation(operationId = "listUserGroup")
    @SaCheckPermission("system:userGroup:list")
    @GetMapping("/list")
    public R<List<UserGroupVo>> list() {
        return R.ok(service.queryList());
    }

    @Operation(operationId = "addUserGroup")
    @SaCheckPermission("system:userGroup:add")
    @PostMapping
    @Log(title = "用户组", businessType = BusinessType.INSERT)
    @RepeatSubmit
    public R<Void> add(@Valid @RequestBody UserGroupBo bo) {
        service.insertByBo(bo, LoginHelper.getUsername());
        return R.ok();
    }

    @Operation(operationId = "editUserGroup")
    @SaCheckPermission("system:userGroup:edit")
    @PutMapping
    @Log(title = "用户组", businessType = BusinessType.UPDATE)
    @RepeatSubmit
    public R<Void> edit(@Valid @RequestBody UserGroupBo bo) {
        service.updateByBo(bo, LoginHelper.getUsername());
        return R.ok();
    }

    @Operation(operationId = "removeUserGroup")
    @SaCheckPermission("system:userGroup:remove")
    @DeleteMapping("/{code}")
    @Log(title = "用户组", businessType = BusinessType.DELETE)
    @RepeatSubmit
    public R<Void> remove(@PathVariable String code) {
        service.deleteByCode(code, LoginHelper.getUsername());
        return R.ok();
    }
}
