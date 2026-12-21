package org.dromara.erp.requisition.domain.vo;

public record RequisitionItemVo(Long id, int lineNo, String categoryCode, String itemCode,
                                String itemName, String specification, String unit, int quantity) {
}
