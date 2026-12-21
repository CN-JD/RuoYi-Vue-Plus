package org.dromara.erp.requisition.mapper;

import lombok.RequiredArgsConstructor;
import org.dromara.erp.requisition.domain.vo.RequisitionItemVo;
import org.springframework.jdbc.core.DataClassRowMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;

import static org.dromara.erp.requisition.mapper.RequisitionStorage.ITEMS;

@Repository
@RequiredArgsConstructor
public class RequisitionItemMapper {
    private final JdbcTemplate db;
    private static final String TABLE = ITEMS.table().name();
    private static final String PARENT = ITEMS.foreignKey();
    private static final String OWNED = " WHERE " + PARENT + "=? AND " + ITEMS.table().column("id") + "=?";
    private static final String SELECT = "SELECT " + ITEMS.table().projection() + " FROM " + TABLE
        + " WHERE " + PARENT + "=? ORDER BY " + ITEMS.orderColumn();
    private static final String INSERT = "INSERT INTO " + TABLE + "(" + ITEMS.table().column("id") + "," + PARENT
        + ITEMS.table().bind(",{lineNo},{categoryCode},{itemCode},{itemName},{specification},{unit},{quantity}) VALUES(?,?,?,?,?,?,?,?,?)");
    // Retained lines never refresh the item snapshot or change their parent.
    private static final String UPDATE = "UPDATE " + TABLE + ITEMS.table().bind(" SET {lineNo}=?,{quantity}=?") + OWNED;

    public List<RequisitionItemVo> list(long id) {
        return db.query(SELECT,
            DataClassRowMapper.newInstance(RequisitionItemVo.class), id);
    }

    public void insert(long id, RequisitionItemVo row) {
        db.update(INSERT, row.id(), id, row.lineNo(), row.categoryCode(),
            row.itemCode(), row.itemName(), row.specification(), row.unit(), row.quantity());
    }

    public void remove(long id, long rowId) {
        db.update("DELETE FROM " + TABLE + OWNED, id, rowId);
    }

    public void park(long id, long rowId) {
        // Free old positions before swapping two rows with a unique line number.
        db.update("UPDATE " + TABLE + ITEMS.table().bind(" SET {lineNo}=-{lineNo}") + OWNED, id, rowId);
    }

    public void update(long id, RequisitionItemVo row) {
        db.update(UPDATE, row.lineNo(), row.quantity(), id, row.id());
    }
}
