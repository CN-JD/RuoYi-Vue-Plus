package org.dromara.system.usergroup.service.impl;

import java.util.*;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.common.core.utils.MapstructUtils;
import org.dromara.common.mybatis.core.query.QueryBuilder;
import org.dromara.system.api.UserGroupService;
import org.dromara.system.datachange.service.IDataChangeService;
import org.dromara.system.domain.vo.SysUserVo;
import org.dromara.system.service.ISysUserService;
import org.dromara.system.usergroup.domain.UserGroup;
import org.dromara.system.usergroup.domain.bo.UserGroupBo;
import org.dromara.system.usergroup.domain.vo.UserGroupVo;
import org.dromara.system.usergroup.mapper.UserGroupMapper;
import org.dromara.system.usergroup.mapper.UserGroupMemberMapper;
import org.dromara.system.usergroup.service.IUserGroupService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class UserGroupServiceImpl implements IUserGroupService, UserGroupService {
    private final UserGroupMapper userGroupMapper;
    private final IDataChangeService changes;
    private final ISysUserService users;
    private final UserGroupMemberMapper members;

    @Override
    public List<Long> activeMemberIds(String code) {
        return members.activeMemberIds(code);
    }

    private Set<Long> visible(Set<Long> ids) {
        if (ids.isEmpty()) {
            return Set.of();
        }
        return users.selectUserByIds(ids, null).stream().map(SysUserVo::getUserId).collect(Collectors.toSet());
    }

    @Override
    public List<UserGroupVo> queryList() {
        var rows = members.members();
        var allowed = visible(rows.stream().map(UserGroupMemberMapper.Member::userId).collect(Collectors.toSet()));
        Map<String, Set<Long>> byCode = new HashMap<>();
        for (var member : rows) {
            if (allowed.contains(member.userId())) {
                byCode.computeIfAbsent(member.groupCode(), k -> new TreeSet<>()).add(member.userId());
            }
        }
        var groups = userGroupMapper.selectVoList(QueryBuilder.lambda(UserGroup.class)
            .orderByAsc(UserGroup::getCode).build());
        groups.forEach(group -> group.setUserIds(byCode.getOrDefault(group.getCode(), Set.of())));
        return groups;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void insertByBo(UserGroupBo bo, String actor) {
        save(bo, false, actor);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updateByBo(UserGroupBo bo, String actor) {
        save(bo, true, actor);
    }

    private void save(UserGroupBo bo, boolean editing, String actor) {
        String code = bo.getCode();
        var old = userGroupMapper.lock(code);
        if (editing != (old != null)) {
            throw new ServiceException(editing ? "用户组不存在" : "用户组已存在");
        }
        var previous = new HashSet<>(members.lockMembers(code));
        var all = new HashSet<>(previous);
        all.addAll(bo.getUserIds());
        var allowed = visible(all);
        if (!allowed.containsAll(bo.getUserIds())) {
            throw new ServiceException("所选成员不可用或超出管理范围");
        }
        // 仅计算当前操作者可见的差集，隐藏成员既不删除也不记录为变更。
        previous.retainAll(allowed);
        var group = MapstructUtils.convert(bo, UserGroup.class);
        if (editing) {
            userGroupMapper.updateById(group);
        } else {
            userGroupMapper.insert(group);
        }
        for (Long id : previous) {
            if (!bo.getUserIds().contains(id)) {
                members.unlink(code, id);
            }
        }
        for (Long id : bo.getUserIds()) {
            if (!previous.contains(id)) {
                members.add(code, id);
            }
        }
        changes.record("userGroup", code, actor, fields(old, previous), fields(group, bo.getUserIds()));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteByCode(String code, String actor) {
        var old = userGroupMapper.lock(code);
        if (old == null) {
            throw new ServiceException("用户组不存在");
        }
        var ids = new HashSet<>(members.lockMembers(code));
        if (!visible(ids).containsAll(ids)) {
            throw new ServiceException("存在不可见或停用成员，请先停用该组");
        }
        userGroupMapper.deleteById(code);
        changes.record("userGroup", code, actor, fields(old, ids), Map.of());
    }

    private Map<String, String> fields(UserGroup row, Set<Long> ids) {
        if (row == null) {
            return Map.of();
        }
        Map<String, String> values = new HashMap<>();
        values.put("名称", row.getName());
        values.put("状态", row.getEnabled() ? "启用" : "停用");
        ids.forEach(id -> values.put("成员 " + id, "已加入"));
        return values;
    }
}
