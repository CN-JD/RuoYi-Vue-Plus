package org.dromara.erp.support;

import org.dromara.common.core.domain.PageResult;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.support.model.DocumentModel.Table;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

/** Per-request scope for documents visible to the owner or a global reader. */
public record DocumentRows<T>(JdbcTemplate db, Table table, String ownerField, long actor,
                              boolean global, RowMapper<T> mapper) {
    private String select() {
        return "SELECT " + table.projection() + ",definition_version FROM " + table.name();
    }

    private String scope() {
        return global ? "" : " WHERE " + table.column(ownerField) + "=?";
    }

    public T load(long id, boolean lock) {
        String where = scope() + (global ? " WHERE " : " AND ") + table.column("id") + "=?";
        Object[] args = global ? new Object[]{id} : new Object[]{actor, id};
        var rows = db.query(select() + where + (lock ? " FOR UPDATE" : ""), mapper, args);
        if (rows.isEmpty()) throw new ServiceException("单据不存在或无权访问");
        return rows.getFirst();
    }

    public static void checkPage(int page, int size) {
        if (page < 1 || size < 1 || size > 100) throw new ServiceException("无效的分页参数");
    }

    public PageResult<T> page(int page, int size) {
        checkPage(page, size);
        Object[] args = global ? new Object[0] : new Object[]{actor};
        long total = db.queryForObject("SELECT COUNT(*) FROM " + table.name() + scope(), Long.class, args);
        String order = " ORDER BY " + table.column("id") + " DESC LIMIT " + size + " OFFSET " + (page - 1L) * size;
        return PageResult.build(db.query(select() + scope() + order, mapper, args), total);
    }
}
