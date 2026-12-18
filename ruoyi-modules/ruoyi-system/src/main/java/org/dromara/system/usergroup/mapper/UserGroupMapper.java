package org.dromara.system.usergroup.mapper;

import org.apache.ibatis.annotations.Select;
import org.dromara.common.mybatis.core.mapper.BaseMapperPlus;
import org.dromara.system.usergroup.domain.UserGroup;
import org.dromara.system.usergroup.domain.vo.UserGroupVo;

public interface UserGroupMapper extends BaseMapperPlus<UserGroup, UserGroupVo> {
    @Select("SELECT * FROM sys_user_group WHERE code=#{code} FOR UPDATE")
    UserGroup lock(String code);
}
