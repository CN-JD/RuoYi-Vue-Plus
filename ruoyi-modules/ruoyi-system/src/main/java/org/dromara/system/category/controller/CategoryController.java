package org.dromara.system.category.controller;

import cn.dev33.satoken.annotation.SaCheckPermission;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.R;
import org.dromara.common.log.annotation.Log;
import org.dromara.common.log.enums.BusinessType;
import org.dromara.common.redis.annotation.RepeatSubmit;
import org.dromara.common.satoken.utils.LoginHelper;
import org.dromara.system.category.domain.bo.CategoryBo;
import org.dromara.system.category.domain.vo.CategoryVo;
import org.dromara.system.category.service.ICategoryService;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/system/category")
@RequiredArgsConstructor
public class CategoryController {
    private final ICategoryService service;

    @Operation(operationId = "listCategory")
    @SaCheckPermission("system:category:list")
    @GetMapping("/list")
    public R<List<CategoryVo>> list() {
        return R.ok(service.queryList());
    }

    @Operation(operationId = "addCategory")
    @SaCheckPermission("system:category:add")
    @PostMapping
    @Log(title = "统一分类", businessType = BusinessType.INSERT)
    @RepeatSubmit
    public R<Void> add(@Valid @RequestBody CategoryBo bo) {
        service.insertByBo(bo, LoginHelper.getUsername());
        return R.ok();
    }

    @Operation(operationId = "editCategory")
    @SaCheckPermission("system:category:edit")
    @PutMapping
    @Log(title = "统一分类", businessType = BusinessType.UPDATE)
    @RepeatSubmit
    public R<Void> edit(@Valid @RequestBody CategoryBo bo) {
        service.updateByBo(bo, LoginHelper.getUsername());
        return R.ok();
    }

    @Operation(operationId = "removeCategory")
    @SaCheckPermission("system:category:remove")
    @DeleteMapping("/{code}")
    @Log(title = "统一分类", businessType = BusinessType.DELETE)
    @RepeatSubmit
    public R<Void> remove(@PathVariable String code) {
        service.deleteByCode(code, LoginHelper.getUsername());
        return R.ok();
    }
}
