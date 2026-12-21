package org.dromara.erp.requisition.service;

import org.dromara.erp.requisition.domain.Operator;
import org.dromara.erp.requisition.domain.bo.RequisitionPreviewBo;
import org.dromara.erp.requisition.domain.vo.RequisitionPreviewVo;

public interface IRequisitionPreviewService {
    boolean available(Operator user);
    RequisitionPreviewVo preview(Operator user, RequisitionPreviewBo request);
}
