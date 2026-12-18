package org.dromara.system.datachange.service;

import org.dromara.common.core.domain.PageResult;
import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.system.datachange.domain.bo.DataChangeBo;
import org.dromara.system.datachange.domain.vo.DataChangeVo;

import java.util.Map;

public interface IDataChangeService {
    PageResult<DataChangeVo> queryPageList(DataChangeBo bo, PageQuery query);

    /** 同一事务内仅记录调用方明确选择的字段。 */
    void record(String module, String code, String actor, Map<String, String> before, Map<String, String> after);
}
