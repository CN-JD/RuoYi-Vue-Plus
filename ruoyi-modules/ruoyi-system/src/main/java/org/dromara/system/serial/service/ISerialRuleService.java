package org.dromara.system.serial.service;

import org.dromara.common.core.domain.PageResult;
import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.system.serial.domain.bo.SerialRuleBo;
import org.dromara.system.serial.domain.vo.SerialRuleVo;

public interface ISerialRuleService {
    PageResult<SerialRuleVo> queryPageList(String keyword, PageQuery query);

    String preview(SerialRuleBo bo);

    void insertByBo(SerialRuleBo bo, String actor);

    void updateByBo(SerialRuleBo bo, String actor);
}
