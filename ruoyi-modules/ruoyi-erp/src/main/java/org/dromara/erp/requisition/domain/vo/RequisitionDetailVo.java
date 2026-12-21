package org.dromara.erp.requisition.domain.vo;

import java.util.List;

public record RequisitionDetailVo(RequisitionVo document, List<RequisitionItemVo> items) {
}
