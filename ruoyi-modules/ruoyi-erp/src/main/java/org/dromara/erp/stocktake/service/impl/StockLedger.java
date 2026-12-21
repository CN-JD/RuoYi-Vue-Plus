package org.dromara.erp.stocktake.service.impl;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.stocktake.domain.StocktakeTypes.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Repository
@RequiredArgsConstructor
@Transactional(propagation = Propagation.MANDATORY)
public class StockLedger {
    private final JdbcTemplate db;

    public List<StockOption> catalog() {
        return db.query("SELECT sku_code,sku_name,quantity FROM erp_stock WHERE enabled=1 ORDER BY sku_code",
            (rs,i) -> new StockOption(rs.getString(1),rs.getString(2),rs.getInt(3)));
    }

    public List<StockLine> lines(long id) {
        return db.query("""
            SELECT id,sku_code,sku_name,counted,book_qty FROM erp_stocktake_line
            WHERE stocktake_id=? ORDER BY sku_code
            """, (rs,i) -> new StockLine(rs.getLong(1),rs.getString(2),rs.getString(3),
                rs.getInt(4),rs.getInt(5)), id);
    }

    public void replace(long id, StocktakeSave data, List<StockLine> before) {
        var inputs = data.items();
        if (inputs == null || inputs.isEmpty() || inputs.size()>8) throw new ServiceException("请选择 1 至 8 种物料");
        var codes = new HashSet<String>();
        var keep = new HashSet<Long>();
        for (var item : inputs) {
            if (item==null || item.skuCode()==null || !codes.add(item.skuCode()) || item.counted()==null
                || item.counted()<0 || item.counted()>999999) throw new ServiceException("物料重复或实盘数量无效");
            if (item.id()!=null && (!keep.add(item.id()) || before.stream().noneMatch(line ->
                line.id().equals(item.id()) && line.skuCode().equals(item.skuCode()))))
                throw new ServiceException("盘点明细归属或编码错误");
        }
        for (var line : before) if (!keep.contains(line.id()))
            db.update("DELETE FROM erp_stocktake_line WHERE stocktake_id=? AND id=?",id,line.id());
        for (var item : inputs) {
            if (item.id()!=null) {
                db.update("UPDATE erp_stocktake_line SET counted=? WHERE stocktake_id=? AND id=?",
                    item.counted(),id,item.id());
            } else if (db.update("""
                INSERT INTO erp_stocktake_line(id,stocktake_id,sku_code,sku_name,counted,book_qty,stock_version)
                SELECT ?,?,sku_code,sku_name,?,quantity,revision FROM erp_stock
                WHERE sku_code=? AND BINARY sku_code=BINARY ? AND enabled=1
                """,IdWorker.getId(),id,item.counted(),item.skuCode(),item.skuCode())!=1)
                throw new ServiceException("物料不存在或已停用");
        }
    }

    private record Count(String code, int actual, int book, long revision) {}

    private List<Count> counts(long id) {
        var rows = db.query("""
            SELECT sku_code,counted,book_qty,stock_version FROM erp_stocktake_line
            WHERE stocktake_id=? ORDER BY sku_code
            """, (rs,i) -> new Count(rs.getString(1),rs.getInt(2),rs.getInt(3),rs.getLong(4)),id);
        if (rows.isEmpty()) throw new ServiceException("缺少盘点明细");
        return rows;
    }

    private ServiceException stale(Count row) {
        return new ServiceException("库存已变化或物料停用，请在草稿删除该行并重新盘点：" + row.code());
    }

    public void checkCurrent(long id) {
        for (var row : counts(id)) {
            if (db.queryForObject("SELECT COUNT(*) FROM erp_stock WHERE sku_code=? AND quantity=? AND revision=? AND enabled=1",
                Integer.class,row.code(),row.book(),row.revision())!=1) throw stale(row);
        }
    }

    // Every posting advances the revision, including zero differences. A later conflict rolls back earlier rows.
    public void post(long id) {
        for (var row : counts(id)) {
            if (db.update("""
                UPDATE erp_stock SET quantity=?,revision=revision+1
                WHERE sku_code=? AND quantity=? AND revision=? AND enabled=1
                """,row.actual(),row.code(),row.book(),row.revision())!=1) throw stale(row);
        }
    }
}
