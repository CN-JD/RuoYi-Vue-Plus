package org.dromara.erp.stocktake.service.impl;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.stocktake.domain.StocktakeTypes.*;
import org.dromara.erp.stocktake.service.StocktakeWorkflow;
import org.dromara.erp.stocktake.service.IStocktakeService;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.erp.support.DocumentRows;
import org.dromara.erp.support.model.DocumentModel;
import org.dromara.system.api.UserGroupService;
import org.dromara.workflow.api.DocumentApproval;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class StocktakeServiceImpl implements IStocktakeService {
    private final JdbcTemplate db;
    private final DocumentRequests requests;
    private final StockLedger ledger;
    private final UserGroupService groups;
    private final ObjectProvider<DocumentApproval> approvals;

    private static final Map<Integer,DocumentModel> MODELS = DocumentModel.releases("stocktake");
    private static final Map<String,Class<?>> INPUTS = Map.of("save",StocktakeSave.class,"decision",Decision.class);

    static {
        for (var model : MODELS.values()) {
            model.verifyInput("stocktake",StocktakeSave.class,"version","items");
            model.verifyInput("stocktakeLine",StockInput.class,"id");
            for (var key : model.rowActions()) model.transition(key);
        }
    }

    private boolean reviewer(Actor user) {
        return (user.can("approve") || user.can("reject")) && groups.activeMemberIds("STOCKTAKE_REVIEWER").contains(user.id());
    }

    private DocumentRows<StocktakeVo> rows(Actor user, boolean history) {
        boolean reviewer = reviewer(user);
        return new DocumentRows<>(db, MODELS.get(1).root(), "applicantId", user.id(),
            reviewer || user.can("audit"), (rs, i) -> {
                long id = rs.getLong("id"), owner = rs.getLong("applicantId");
                int release = rs.getInt("definition_version");
                String status = rs.getString("status");
                var model = DocumentModel.require(MODELS, release);
                List<String> allowed = history ? List.of() : StocktakeWorkflow.policy(approvals)
                    .reviewActions(model, release, id, status, user.id(), owner, reviewer, user::can, Set.of());
                return new StocktakeVo(id, owner, rs.getString("purpose"), rs.getDate("countDate").toLocalDate(),
                    status, rs.getInt("version"), release, allowed);
            });
    }

    public PageResult<StocktakeVo> list(Actor user, int page, int size) {
        if (!user.can("list")) throw new ServiceException("查询无效");
        return rows(user, false).page(page, size);
    }

    public StocktakeDetail detail(Actor user,long id) {
        if (!user.can("query")) throw new ServiceException("无查看权限");
        return new StocktakeDetail(rows(user, false).load(id, false),ledger.lines(id));
    }

    public StocktakeDetail task(Actor user,long taskId,boolean history) {
        var ticket = StocktakeWorkflow.policy(approvals).resolve(taskId, history, user.id(), user::can);
        var doc = rows(user, history).load(ticket.documentId(), false);
        ticket.check(doc.definitionVersion(), StocktakeWorkflow.active(doc.status()), doc.allowedActions());
        return new StocktakeDetail(doc,ledger.lines(doc.id()));
    }

    public List<StockOption> catalog() { return ledger.catalog(); }

    public List<Long> reviewers(Actor user, long id) {
        if (!user.can("history")) throw new ServiceException("无历史权限");
        var doc = rows(user, true).load(id, false);
        return StocktakeWorkflow.policy(approvals).reviewers(doc.definitionVersion(), id, doc.applicantId(),
            doc.status(), () -> groups.activeMemberIds("STOCKTAKE_REVIEWER"));
    }

    public List<StocktakeEvent> history(Actor user,long id) {
        if (!user.can("history")) throw new ServiceException("无历史权限");
        rows(user, true).load(id, false);
        return db.query("""
            SELECT version,action_code,to_status,operator_name,opinion,create_time FROM erp_document_history
            WHERE document_type='stocktake' AND document_id=? ORDER BY version
            """,(rs,i) -> new StocktakeEvent(rs.getInt(1),rs.getString(2),rs.getString(3),
                rs.getString(4),rs.getString(5),rs.getString(6)),id);
    }

    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public StocktakeResult execute(Actor user,String key,Long id,String action,Command body) {
        DocumentRequests.checkCommand(user.can(action), action, id, body.version());
        var result=requests.execute(user.id(),"stocktake."+action,key,Arrays.asList(id,body),()->apply(user,id,action,body));
        return new StocktakeResult(result.id(),result.version(),result.status());
    }

    private DocumentRequests.Receipt apply(Actor user,Long target,String action,Command body) {
        var old=target==null?null:rows(user, false).load(target, true);
        if (old != null) DocumentRequests.checkUpdate(old.version(), body.version(), old.allowedActions(), action);
        int release = requests.definitionVersion("stocktake", old == null ? null : old.definitionVersion());
        var step=DocumentModel.require(MODELS, release).transition(action);
        if (!INPUTS.get(step.input()).isInstance(body)) throw new ServiceException("动作参数不匹配");
        String from=old==null?null:old.status(), next=step.next(from);
        long id=target==null?IdWorker.getId():target;
        int version=old==null?1:old.version()+1;
        var lines=old==null?List.<StockLine>of():ledger.lines(id);
        String note=body instanceof Decision d?d.note():null;
        if ((step.nonBlank().contains("note") && (note==null || note.isBlank())) || (note!=null && note.length()>200))
            throw new ServiceException("请填写有效的办理意见");
        if (body instanceof Decision) {
            if (action.equals("submit")) ledger.checkCurrent(id);
            StocktakeWorkflow.policy(approvals).progress(release, id, Long.toString(id), user.id(), action, note,
                old.applicantId(), () -> requests.reviewers("stocktake", id, groups.activeMemberIds("STOCKTAKE_REVIEWER")));
            if (action.equals("approve")) ledger.post(id);
        }
        var purpose=body instanceof StocktakeSave save?save.purpose().strip():old.purpose();
        var date=body instanceof StocktakeSave save?save.countDate():old.countDate();
        if (purpose.isBlank() || purpose.length()>200 || date==null || date.isAfter(java.time.LocalDate.now(java.time.ZoneId.of("Asia/Shanghai")))) throw new ServiceException("请核对盘点说明，盘点日期不能晚于今天");
        if (old==null) {
            db.update("INSERT INTO erp_stocktake(id,applicant_id,purpose,count_date,status,version,definition_version) VALUES(?,?,?,?,?,?,?)",
                id,user.id(),purpose,date,next,version,release);
        } else if (db.update("UPDATE erp_stocktake SET purpose=?,count_date=?,status=?,version=? WHERE id=? AND version=? AND status=?",
            purpose,date,next,version,id,old.version(),from)!=1) throw new ServiceException("版本冲突");
        if (body instanceof StocktakeSave save) ledger.replace(id,save,lines);
        return requests.finish("stocktake", new DocumentRequests.Receipt(id, Long.toString(id), version, next),
            action, from, user.id(), user.name(), note,
            old==null?Map.of():snapshot(from,old.purpose(),old.countDate(),lines),
            snapshot(next,purpose,date,ledger.lines(id)));
    }

    private Map<String,String> snapshot(String status,String purpose,java.time.LocalDate date,List<StockLine> lines) {
        var values=new TreeMap<String,String>();
        values.put("status",status);
        values.put("countDate",date.toString());
        values.put("purpose",purpose);
        for (var line:lines) {
            String prefix="items."+line.id()+".";
            values.put(prefix+"skuCode",line.skuCode());
            values.put(prefix+"skuName",line.skuName());
            values.put(prefix+"counted",Integer.toString(line.counted()));
            values.put(prefix+"bookQty",Integer.toString(line.bookQty()));
        }
        return values;
    }
}
