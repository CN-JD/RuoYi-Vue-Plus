package org.dromara.system.api;

import java.util.List;

public interface UserGroupService {
    /** 仅解析启用组中的有效用户，用于通知等内部业务，不授予角色或数据权限。 */
    List<Long> activeMemberIds(String code);
}
