package org.dromara.erp.requisition.service.impl;

import lombok.RequiredArgsConstructor;
import org.dromara.erp.requisition.domain.vo.SupplyVo;
import org.dromara.system.api.CategoryLookup;
import org.springframework.stereotype.Component;

import java.util.List;

import static org.dromara.erp.requisition.mapper.RequisitionStorage.MODEL;

/** 领用目录提供方。历史单据读取不依赖当前目录。 */
@Component
@RequiredArgsConstructor
public class OfficeSupplyCatalog {
    private static final String QUERY = "/queries/supplies";
    private static final String KIND = MODEL.value(QUERY + "/requiresCategory/kind");
    private static final String CODE = MODEL.value(QUERY + "/requiresCategory/code");
    private static final List<SupplyVo> CATALOG = List.of(
        new SupplyVo("P001", "A4打印纸", "80g", "包", CODE),
        new SupplyVo("P002", "签字笔", "黑色", "支", CODE),
        new SupplyVo("P003", "文件夹", "蓝色", "个", CODE));

    private final CategoryLookup categories;

    public List<SupplyVo> available() {
        return categories.exists(KIND, CODE) ? CATALOG : List.of();
    }
}
