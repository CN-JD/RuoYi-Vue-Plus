package org.dromara.erp.loan.service;

import org.dromara.erp.loan.domain.LoanTypes.*;
import org.dromara.common.core.domain.PageResult;
import java.util.List;

public interface ILoanService {
    PageResult<LoanVo> list(Actor actor, int page, int size);
    LoanDetail task(Actor actor, long taskId, boolean history);
    LoanDetail detail(Actor actor, long id);
    List<Long> reviewers(Actor user, long id);
    List<LoanEvent> history(Actor actor, long id);
    LoanResult execute(Actor actor, String key, Long id, String action, Command input);
}
