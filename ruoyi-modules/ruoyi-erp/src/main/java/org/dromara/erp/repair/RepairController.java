package org.dromara.erp.repair;

import cn.dev33.satoken.annotation.SaCheckPermission;
import cn.dev33.satoken.stp.StpUtil;
import cn.dev33.satoken.annotation.SaMode;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.R;
import org.dromara.erp.support.DocumentRequests;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/biz/repairs")
@RequiredArgsConstructor
@SaCheckPermission("biz:apps:list")
public class RepairController {
    private final RepairService repairs;

    @GetMapping
    @SaCheckPermission(value = {"biz:apps:repair", "biz:apps:apply"}, mode = SaMode.OR)
    public R<List<RepairService.Job>> list() {
        return R.ok(repairs.list(StpUtil.hasPermission("biz:apps:repair"), StpUtil.hasPermission("biz:apps:apply")));
    }

    @PostMapping
    @SaCheckPermission(value = {"biz:apps:repair", "biz:apps:apply"}, mode = SaMode.OR)
    public R<DocumentRequests.Receipt> act(@RequestBody RepairService.Command command,
                                           @RequestHeader("Idempotency-Key") String key) {
        return R.ok(repairs.act(command, key, StpUtil.hasPermission("biz:apps:repair"), StpUtil.hasPermission("biz:apps:apply")));
    }
}
