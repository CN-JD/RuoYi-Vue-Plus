package org.dromara.system.service.impl;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.dromara.system.api.ApproverDirectory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class ApproverDirectoryImpl implements ApproverDirectory {
    private final JdbcTemplate db;

    @Override
    public List<String> leaders(long user, int levels) {
        Long dept=db.queryForObject("SELECT dept_id FROM sys_user WHERE user_id=?",Long.class,user);
        var result=new java.util.ArrayList<String>();
        var visited=new java.util.HashSet<Long>();
        for(int i=0;i<levels && dept!=null && visited.add(dept);i++) {
            var rows=db.query("SELECT parent_id,leader FROM sys_dept WHERE dept_id=? AND status='0' AND del_flag='0'",
                (r,n)->new Long[]{r.getObject(1,Long.class),r.getObject(2,Long.class)},dept);
            if(rows.size()!=1 || rows.getFirst()[1]==null) break;
            result.add(rows.getFirst()[1].toString());
            dept=rows.getFirst()[0];
        }
        return result;
    }

    @Override
    public List<String> departmentPeers(long user) {
        return db.queryForList("""
            SELECT CAST(p.user_id AS CHAR) FROM sys_user p JOIN sys_user u ON u.dept_id=p.dept_id
            JOIN sys_dept d ON d.dept_id=u.dept_id AND d.status='0' AND d.del_flag='0'
            WHERE u.user_id=? AND p.status='0' AND p.del_flag='0'
            """, String.class, user);
    }

    private static final String GRANTS = """
            FROM sys_user u
            JOIN sys_user_role ur ON ur.user_id=u.user_id
            JOIN sys_role r ON r.role_id=ur.role_id AND r.status='0' AND r.del_flag='0'
            JOIN sys_role_menu rm ON rm.role_id=r.role_id
            JOIN sys_menu m ON m.menu_id=rm.menu_id AND m.status='0'
            WHERE u.status='0' AND u.del_flag='0' AND m.perms=?
            """;

    @Override
    public boolean eligible(String permission, long userId) {
        return Boolean.TRUE.equals(db.queryForObject(
            "SELECT EXISTS(SELECT 1 " + GRANTS + " AND u.user_id=?)", Boolean.class, permission, userId));
    }

    @Override
    public List<Person> eligible(String permission) {
        return db.query("SELECT DISTINCT u.user_id,u.nick_name,u.user_name " + GRANTS + " ORDER BY u.user_id",
            (rs,n)->new Person(rs.getString(1),rs.getString(2)+" ("+rs.getString(3)+")"), permission);
    }
}
