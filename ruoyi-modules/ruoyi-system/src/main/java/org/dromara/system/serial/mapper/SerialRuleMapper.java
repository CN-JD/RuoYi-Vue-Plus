package org.dromara.system.serial.mapper;

import org.apache.ibatis.annotations.*;
import org.dromara.common.mybatis.core.mapper.BaseMapperPlus;
import org.dromara.system.serial.domain.SerialRule;
import org.dromara.system.serial.domain.vo.SerialRuleVo;

public interface SerialRuleMapper extends BaseMapperPlus<SerialRule, SerialRuleVo> {
    @Select("SELECT * FROM sys_serial_rule WHERE code=#{code} FOR UPDATE")
    SerialRule lock(String code);

    @Update("UPDATE sys_serial_rule SET last_period=#{period}, issued_value=#{value} WHERE code=#{code}")
    int advance(@Param("code") String code, @Param("period") String period, @Param("value") long value);
}
