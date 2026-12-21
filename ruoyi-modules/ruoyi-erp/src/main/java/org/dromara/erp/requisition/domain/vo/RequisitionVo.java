package org.dromara.erp.requisition.domain.vo;

import java.util.List;

public record RequisitionVo(Long id, String documentNo, Long applicantId, String applicantName,
                            Long deptId, String applyDate, String reason, String status, int version,
                            String submitTime, Long approveBy, String approveTime, List<String> allowedActions,
                            int definitionVersion) {
}
