package org.dromara.system.usergroup.mapper;

import org.apache.ibatis.annotations.*;

import java.util.List;

/** 双列主键的关系表，变更前由用户组服务锁定主表。 */
public interface UserGroupMemberMapper {
    record Member(String groupCode, Long userId) {}

    @Select("SELECT group_code,user_id FROM sys_user_group_member")
    List<Member> members();

    @Select("SELECT user_id FROM sys_user_group_member WHERE group_code=#{code} FOR UPDATE")
    List<Long> lockMembers(String code);

    @Select("SELECT m.user_id FROM sys_user_group_member m JOIN sys_user_group g ON m.group_code=g.code "
        + "JOIN sys_user u ON u.user_id=m.user_id WHERE g.code=#{code} AND g.enabled=TRUE "
        + "AND u.status='0' AND u.del_flag='0' ORDER BY m.user_id")
    List<Long> activeMemberIds(String code);

    @Insert("INSERT INTO sys_user_group_member(group_code,user_id) VALUES(#{code},#{id})")
    void add(@Param("code") String code, @Param("id") Long id);

    @Delete("DELETE FROM sys_user_group_member WHERE group_code=#{code} AND user_id=#{id}")
    void unlink(@Param("code") String code, @Param("id") Long id);
}
