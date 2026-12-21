package org.dromara.erp.stocktake.service;

import org.dromara.common.core.domain.PageResult;
import org.dromara.erp.stocktake.domain.StocktakeTypes.*;
import java.util.List;

public interface IStocktakeService {
    PageResult<StocktakeVo> list(Actor actor, int page, int size);
    StocktakeDetail detail(Actor actor, long id);
    StocktakeDetail task(Actor actor, long taskId, boolean history);
    List<StockOption> catalog();
    List<Long> reviewers(Actor user, long id);
    List<StocktakeEvent> history(Actor actor, long id);
    StocktakeResult execute(Actor actor, String key, Long id, String action, Command body);
}
