package ${pkg};

import cn.dev33.satoken.annotation.SaCheckPermission;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import org.dromara.common.core.domain.R;

@RestController
@RequestMapping("/erp/${key}")
@RequiredArgsConstructor
public class ${name}Controller {
    private final ${name}Service service;

    @GetMapping("/{id}")
    @SaCheckPermission("erp:${key}:query")
    public R<${name}Detail> detail(@PathVariable Long id) {
        return R.ok(service.detail(id));
    }

    @PostMapping
    @SaCheckPermission("erp:${key}:add")
    public R<Long> add(@RequestHeader("Idempotency-Key") String key, @Valid @RequestBody ${name}Command body) {
        return R.ok(service.save(null, key, body));
    }

    @PutMapping("/{id}")
    @SaCheckPermission("erp:${key}:edit")
    public R<Long> edit(@PathVariable Long id, @RequestHeader("Idempotency-Key") String key,
                        @Valid @RequestBody ${name}Command body) {
        return R.ok(service.save(id, key, body));
    }
<#list actions as action>

    @PostMapping("/{id}/${action}")
    @SaCheckPermission("erp:${key}:${action}")
    public R<Void> ${action}${name}(@PathVariable Long id, @RequestHeader("Idempotency-Key") String key,
                                    @Valid @RequestBody ${name}Command.${action?cap_first}Input decision) {
        service.${action}${name}(id,key,decision);
        return R.ok();
    }
</#list>
}
