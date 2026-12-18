package org.dromara.system.usergroup;

import org.dromara.common.core.exception.ServiceException;
import org.dromara.system.api.UserGroupService;
import org.dromara.system.domain.vo.SysUserVo;
import org.dromara.system.support.FeatureDatabaseTest;
import org.dromara.system.usergroup.domain.bo.UserGroupBo;
import org.dromara.system.usergroup.service.IUserGroupService;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class UserGroupTest extends FeatureDatabaseTest {
    @Test
    void scopedMembershipAndActivation() {
        jdbc.execute("INSERT INTO sys_user(user_id,user_name,nick_name,status) VALUES "
            + "(1,'a','A','0'),(2,'b','B','0'),(3,'c','C','1')");
        var user = new SysUserVo();
        user.setUserId(1L);
        when(users.selectUserByIds(anyCollection(), isNull())).thenReturn(List.of(user));
        var groups = context.getBean(IUserGroupService.class);
        var api = context.getBean(UserGroupService.class);
        var form = new UserGroupBo();
        form.setCode("TEAM");
        form.setName("评审");
        form.setEnabled(true);
        form.setUserIds(Set.of(1L));
        groups.insertByBo(form, "admin");
        assertEquals(Set.of(1L), groups.queryList().getFirst().getUserIds());
        form.setUserIds(Set.of(2L));
        assertThrows(ServiceException.class, () -> groups.updateByBo(form, "editor"));
        jdbc.execute("INSERT INTO sys_user_group_member VALUES('TEAM',2),('TEAM',3)");
        form.setUserIds(Set.of());
        groups.updateByBo(form, "editor");
        assertTrue(groups.queryList().getFirst().getUserIds().isEmpty());
        assertEquals(List.of(2L), api.activeMemberIds("TEAM"));
        assertThrows(ServiceException.class, () -> groups.deleteByCode("TEAM", "editor"));
        form.setEnabled(false);
        groups.updateByBo(form, "editor");
        assertTrue(api.activeMemberIds("TEAM").isEmpty());
    }
}
