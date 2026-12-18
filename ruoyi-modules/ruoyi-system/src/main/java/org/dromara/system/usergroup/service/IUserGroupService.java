package org.dromara.system.usergroup.service;

import org.dromara.system.usergroup.domain.bo.UserGroupBo;
import org.dromara.system.usergroup.domain.vo.UserGroupVo;

import java.util.List;

public interface IUserGroupService {
    List<UserGroupVo> queryList();

    void insertByBo(UserGroupBo bo, String actor);

    void updateByBo(UserGroupBo bo, String actor);

    void deleteByCode(String code, String actor);
}
