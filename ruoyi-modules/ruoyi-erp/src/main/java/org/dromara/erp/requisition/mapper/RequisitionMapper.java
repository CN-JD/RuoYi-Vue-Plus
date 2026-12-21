package org.dromara.erp.requisition.mapper;

import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.requisition.domain.Operator;
import org.dromara.erp.requisition.domain.RequisitionAction;
import org.dromara.erp.requisition.domain.bo.RequisitionSaveBo;
import org.dromara.erp.requisition.domain.vo.*;
import org.springframework.jdbc.core.DataClassRowMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.*;

import static org.dromara.erp.requisition.mapper.RequisitionStorage.HEADER;

@Repository
@RequiredArgsConstructor
public class RequisitionMapper {
    private final JdbcTemplate db;

    public record Header(Long id, String documentNo, Long applicantId, String applicantName, Long deptId,
                         String applyDate, String reason, String status, int version, String submitTime,
                         Long approveBy, String approveTime, int definitionVersion) {}

    private static final DataClassRowMapper<Header> ROW = DataClassRowMapper.newInstance(Header.class);
    private static final String SELECT = "SELECT " + HEADER.projection();
    private static final String FROM = " FROM " + HEADER.name();
    private static final String INSERT = "INSERT INTO " + HEADER.name() + HEADER.bind(
        "({id},{documentNo},{applicantId},{applicantName},{deptId},{applyDate},{reason},{status},{version},{definitionVersion}) VALUES(?,?,?,?,?,?,?,'DRAFT',1,?)");

    public Header find(long id, boolean lock) {
        var rows = db.query(SELECT + FROM + HEADER.bind(" WHERE {id}=?") + (lock ? " FOR UPDATE" : ""), ROW, id);
        if (rows.isEmpty()) throw new ServiceException("单据不存在或无权访问");
        return rows.getFirst();
    }

    public PageResult<Header> page(Operator actor, boolean reviewer, String keyword, String status, int page, int size) {
        var args = new ArrayList<Object>();
        String where = FROM + " WHERE 1=1";
        if (!actor.admin() && !actor.can("audit")) {
            where += HEADER.bind(" AND ({applicantId}=? OR ({deptId}=? AND {status} <> 'DRAFT'))");
            args.add(actor.id());
            args.add(reviewer ? actor.department() : -1L);
        }
        if (keyword != null && !keyword.isBlank()) {
            where += HEADER.bind(" AND {documentNo} LIKE ?");
            args.add("%" + keyword.trim() + "%");
        }
        if (status != null && !status.isBlank()) {
            where += HEADER.bind(" AND {status}=?");
            args.add(status);
        }
        long total = db.queryForObject("SELECT count(*)" + where, Long.class, args.toArray());
        args.add(size);
        args.add((long) (page - 1) * size);
        return PageResult.build(db.query(SELECT + where + HEADER.bind(" ORDER BY {id} DESC LIMIT ? OFFSET ?"), ROW, args.toArray()), total);
    }

    public void insert(long id, String number, Operator actor, RequisitionSaveBo data, int release) {
        db.update(INSERT, id, number, actor.id(), actor.name(), actor.department(), data.applyDate(), data.reason(), release);
    }

    public void update(Header old, int version, RequisitionAction action, Operator actor, RequisitionSaveBo data) {
        String extra = switch (action) {
            case SUBMIT -> ",{submitTime}=CURRENT_TIMESTAMP";
            case WITHDRAW -> ",{submitTime}=NULL";
            case APPROVE -> ",{approveTime}=CURRENT_TIMESTAMP,{approveBy}=?";
            case EDIT -> ",{applyDate}=?,{reason}=?";
            default -> "";
        };
        List<Object> args = new ArrayList<>();
        args.add(action.next(old.definitionVersion(), old.status()));
        if (action == RequisitionAction.APPROVE) args.add(actor.id());
        if (action == RequisitionAction.EDIT) {
            args.add(data.applyDate());
            args.add(data.reason());
        }
        args.addAll(List.of(old.id(), version, old.status()));
        int count = db.update("UPDATE " + HEADER.name() + HEADER.bind(" SET {version}={version}+1,{status}=?,update_time=CURRENT_TIMESTAMP"
            + extra + " WHERE {id}=? AND {version}=? AND {status}=?"), args.toArray());
        if (count != 1) throw new ServiceException("单据版本冲突，请刷新后重试");
    }

    public List<RequisitionHistoryVo> history(long id) {
        return db.query("SELECT * FROM erp_document_history WHERE document_type='requisition' AND document_id=? ORDER BY version",
            DataClassRowMapper.newInstance(RequisitionHistoryVo.class), id);
    }
}
