package org.dromara.erp.requisition.service;

import java.util.List;
import org.dromara.common.core.domain.PageResult;
import org.dromara.erp.requisition.domain.*;
import org.dromara.erp.requisition.domain.bo.*;
import org.dromara.erp.requisition.domain.vo.*;

public interface IRequisitionService {
    PageResult<RequisitionVo> list(Operator actor, String keyword, String status, int pageNum, int pageSize);
    RequisitionDetailVo task(Operator actor, long taskId, boolean history);
    RequisitionDetailVo detail(Operator actor, long id);
    List<Long> reviewers(Operator user, long id);
    List<RequisitionHistoryVo> history(Operator actor, long id);
    List<SupplyVo> supplies();
    RequisitionResult save(Operator actor, String key, Long id, RequisitionSaveBo data);
    RequisitionResult transition(Operator actor, String key, long id, RequisitionAction action, RequisitionActionBo data);
}
