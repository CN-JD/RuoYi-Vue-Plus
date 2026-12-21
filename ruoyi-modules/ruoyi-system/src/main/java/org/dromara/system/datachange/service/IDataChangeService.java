package org.dromara.system.datachange.service;

import org.dromara.common.core.domain.PageResult;
import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.system.datachange.domain.bo.DataChangeBo;
import org.dromara.system.datachange.domain.vo.DataChangeVo;


public interface IDataChangeService extends org.dromara.system.api.ChangeRecorder {
    PageResult<DataChangeVo> queryPageList(DataChangeBo bo, PageQuery query);

}
