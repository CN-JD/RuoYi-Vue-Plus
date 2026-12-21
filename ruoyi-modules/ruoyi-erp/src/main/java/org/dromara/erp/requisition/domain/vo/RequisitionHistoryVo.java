package org.dromara.erp.requisition.domain.vo;

public record RequisitionHistoryVo(int version, String actionCode, String fromStatus, String toStatus,
                                   String operatorName, String opinion, String createTime) {
}
