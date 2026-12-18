package org.dromara.system.datachange.controller;

import cn.dev33.satoken.annotation.SaCheckPermission;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.core.domain.R;
import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.system.datachange.domain.bo.DataChangeBo;
import org.dromara.system.datachange.domain.vo.DataChangeVo;
import org.dromara.system.datachange.service.IDataChangeService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/system/dataChange")
@RequiredArgsConstructor
public class DataChangeController {
    private final IDataChangeService service;

    @Operation(operationId = "listDataChange")
    @SaCheckPermission("system:dataChange:list")
    @GetMapping("/list")
    public R<PageResult<DataChangeVo>> list(DataChangeBo bo, PageQuery query) {
        return R.ok(service.queryPageList(bo, query));
    }
}
