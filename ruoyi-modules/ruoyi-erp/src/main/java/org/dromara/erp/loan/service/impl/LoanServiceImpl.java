package org.dromara.erp.loan.service.impl;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.loan.domain.LoanTypes.*;
import org.dromara.erp.loan.service.ILoanService;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.erp.support.DocumentRows;
import org.dromara.erp.support.ApprovalPolicy;
import org.dromara.erp.loan.service.LoanWorkflow;
import org.dromara.workflow.api.DocumentApproval;
import org.springframework.beans.factory.ObjectProvider;
import org.dromara.erp.support.model.DocumentModel;
import org.dromara.system.api.UserGroupService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class LoanServiceImpl implements ILoanService {
    private final JdbcTemplate db;
    private final DocumentRequests requests;
    private final UserGroupService groups;

    private static final Map<Integer, DocumentModel> MODELS = DocumentModel.releases("loan");
    private final ObjectProvider<DocumentApproval> approvals;

    private ApprovalPolicy policy() {
        return LoanWorkflow.policy(approvals);
    }

    private static final DocumentModel.Table ROOT = MODELS.get(1).root();
    private static final DocumentModel.Child CHILD = MODELS.get(1).child("devices");
    private static final Map<String,Class<?>> INPUTS = Map.of("save", LoanSave.class, "decision", LoanDecision.class,
        "handover", Handover.class, "receipt", ReceiptInput.class);

    private static DocumentModel.Transition rule(DocumentModel model, String key) {
        return key.equals("receive") ? model.transition(key, Set.of("outstanding","settled")) : model.transition(key);
    }

    static {
        for (var model : MODELS.values()) {
            model.verifyInput("loan", LoanSave.class, "version","devices");
            model.verifyInput("loanLine", Device.class, "id");
            for (String action : model.rowActions()) rule(model, action);
            rule(model, "add");
        }
    }

    private record Access(Actor actor, boolean reviewer, boolean custodian) {
        boolean global() { return reviewer || custodian || actor.can("audit"); }
        boolean allows(DocumentModel model, LoanVo row, String key) {
            var transition = rule(model, key);
            if (!actor.can(key) || !transition.sources().contains(row.status())) return false;
            boolean owner = row.borrowerId() == actor.id();
            return switch (transition.guard()) {
                case "role:owner" -> owner;
                case "policy:reviewOther" -> reviewer && !owner;
                case "role:custodian" -> custodian;
                default -> false;
            };
        }
    }

    private Access access(Actor actor) {
        return new Access(actor, groups.activeMemberIds("LOAN_REVIEWER").contains(actor.id()),
            groups.activeMemberIds("LOAN_CUSTODIAN").contains(actor.id()));
    }

    private LoanVo read(ResultSet rs, Access access, boolean history) throws SQLException {
        var row = new LoanVo(rs.getLong("id"), rs.getLong("borrowerId"), rs.getString("purpose"),
            rs.getInt("version"), rs.getString("status"), rs.getInt("definition_version"), List.of());
        var model = DocumentModel.require(MODELS, row.definitionVersion());
        if (history) return row;
        var actions = model.rowActions().stream().filter(a -> access.allows(model, row, a)).toList();
        if (!actions.isEmpty() && LoanWorkflow.active(row.status())) {
            actions = actions.stream().filter(policy().grants(row.definitionVersion(), row.id(), access.actor().id(), row.status())).toList();
        }
        return new LoanVo(row.id(), row.borrowerId(), row.purpose(), row.version(), row.status(),
            row.definitionVersion(), actions);
    }

    private DocumentRows<LoanVo> rows(Actor actor, boolean history) {
        var access = access(actor);
        return new DocumentRows<>(db, ROOT, "borrowerId", actor.id(), access.global(),
            (rs, i) -> read(rs, access, history));
    }

    public PageResult<LoanVo> list(Actor actor, int page, int size) {
        if (!actor.can("list")) throw new ServiceException("无效查询");
        return rows(actor, false).page(page, size);
    }

    public LoanDetail detail(Actor actor, long id) {
        if (!actor.can("query")) throw new ServiceException("无查看权限");
        return new LoanDetail(rows(actor, false).load(id, false), balances(id));
    }

    public LoanDetail task(Actor actor, long taskId, boolean history) {
        var ticket = policy().resolve(taskId, history, actor.id(), actor::can);
        var row = rows(actor, history).load(ticket.documentId(), false);
        ticket.check(row.definitionVersion(), LoanWorkflow.active(row.status()), row.allowedActions());
        return new LoanDetail(row, balances(row.id()));
    }

    public List<Long> reviewers(Actor user, long id) {
        if (!user.can("history")) throw new ServiceException("无历史权限");
        var doc = rows(user, true).load(id, false);
        return LoanWorkflow.policy(approvals).reviewers(doc.definitionVersion(), id, doc.borrowerId(),
            doc.status(), () -> groups.activeMemberIds("LOAN_REVIEWER"));
    }

    public List<LoanEvent> history(Actor actor, long id) {
        if (!actor.can("history")) throw new ServiceException("无历史权限");
        rows(actor, true).load(id, false);
        return db.query("""
            SELECT h.*,l.device_code,m.delta FROM erp_document_history h
            LEFT JOIN erp_loan_movement m ON h.document_id=m.loan_id AND h.version=m.version
            LEFT JOIN erp_loan_line l ON l.id=m.line_id
            WHERE h.document_type='loan' AND h.document_id=? ORDER BY h.version,m.line_id
            """, (rs,i) -> new LoanEvent(rs.getInt("version"),rs.getString("action_code"),rs.getString("from_status"),
            rs.getString("to_status"),rs.getString("operator_name"),rs.getString("opinion"),rs.getString("create_time"),
            rs.getString("device_code"),rs.getObject("delta",Integer.class)), id);
    }

    private List<Balance> balances(long id) {
        return db.query("""
            SELECT l.id,l.device_code,l.qty,
              SUM(CASE WHEN m.delta>0 THEN m.delta ELSE 0 END) issued,
              SUM(CASE WHEN m.delta<0 THEN -m.delta ELSE 0 END) returned_qty
            FROM erp_loan_line l LEFT JOIN erp_loan_movement m ON l.loan_id=m.loan_id AND l.id=m.line_id
            WHERE l.loan_id=? GROUP BY l.id,l.device_code,l.qty ORDER BY l.id
            """, (rs,i) -> {
            int issued = rs.getInt("issued"), returned = rs.getInt("returned_qty");
            return new Balance(rs.getLong("id"),rs.getString("device_code"),rs.getInt("qty"),issued,returned,issued-returned);
        }, id);
    }

    @Transactional(rollbackFor = Exception.class, isolation = org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public LoanResult execute(Actor actor, String key, Long id, String action, Command input) {
        DocumentRequests.checkCommand(actor.can(action), action, id, input.version());
        var receipt = requests.execute(actor.id(), "loan."+action, key, Arrays.asList(id,input),
            () -> apply(actor,id,action,input));
        return new LoanResult(receipt.id(),receipt.version(),receipt.status());
    }

    private DocumentRequests.Receipt apply(Actor actor, Long target, String action, Command input) {
        LoanVo old = target == null ? null : rows(actor, false).load(target, true);
        if (old != null) DocumentRequests.checkUpdate(old.version(), input.version(), old.allowedActions(), action);
        int release = requests.definitionVersion("loan", old == null ? null : old.definitionVersion());
        var model = DocumentModel.require(MODELS, release);
        var step = rule(model, action);
        if (!INPUTS.get(step.input()).isInstance(input)) throw new ServiceException("动作参数错误");
        long id = old == null ? IdWorker.getId() : target;
        int version = old == null ? 1 : old.version()+1;
        String from = old == null ? null : old.status();
        var lines = old == null ? List.<Balance>of() : balances(id);
        String opinion = null;
        String next;
        if (input instanceof ReceiptInput receipt) {
            var line = lines.stream().filter(b -> b.id().equals(receipt.lineId())).findFirst()
                .orElseThrow(() -> new ServiceException("明细不属于此单"));
            int amount = receipt.amount();
            if (amount <= 0 || amount > line.remaining()) throw new ServiceException("归还数量超过本行待还数量或无效");
            move(id,line.id(),version,-amount);
            int remaining = lines.stream().mapToInt(Balance::remaining).sum() - amount;
            next = step.outcomes().get(remaining == 0 ? "settled" : "outstanding");
        } else {
            next = step.next(from);
            if (input instanceof Handover issue) {
                opinion = issue.reference();
                if (opinion == null || opinion.isBlank() || lines.isEmpty()) throw new ServiceException("交接信息不完整");
                for (var line : lines) move(id,line.id(),version,line.quantity());
            }
            if (input instanceof LoanDecision decision) {
                opinion = decision.note();
                if (step.nonBlank().contains("note") && (opinion == null || opinion.isBlank()))
                    throw new ServiceException("请填写意见");
                policy().progress(release, id, Long.toString(id), actor.id(), action, opinion,
                    old.borrowerId(), () -> requests.reviewers("loan", id, groups.activeMemberIds("LOAN_REVIEWER")));
            }
        }
        String purpose = input instanceof LoanSave save ? save.purpose().strip() : old.purpose();
        if (purpose.isBlank() || purpose.length() > 200) throw new ServiceException("借用用途无效");
        if (old == null) {
            db.update("INSERT INTO erp_loan(id,borrower_id,purpose,status,version,definition_version) VALUES(?,?,?,?,?,?)",
                id,actor.id(),purpose,next,version,release);
        } else if (db.update("UPDATE erp_loan SET purpose=?,status=?,version=? WHERE id=? AND status=? AND version=?",
                purpose,next,version,id,from,old.version()) != 1) throw new ServiceException("版本冲突，请刷新");
        if (input instanceof LoanSave save) replace(id,save.devices(),lines);
        return requests.finish("loan", new DocumentRequests.Receipt(id, Long.toString(id), version, next),
            action, from, actor.id(), actor.name(), opinion,
            old == null ? Map.of() : snapshot(from,old.purpose(),lines),
            snapshot(next,purpose,balances(id)));
    }

    private void move(long id, long line, int version, int delta) {
        db.update("INSERT INTO erp_loan_movement(loan_id,line_id,version,delta) VALUES(?,?,?,?)",id,line,version,delta);
    }

    private void replace(long id, List<Device> devices, List<Balance> old) {
        if (devices.size() < CHILD.minimum() || devices.size() > CHILD.maximum()) throw new ServiceException("明细数量无效");
        var codes = new HashSet<String>();
        var retained = new HashSet<Long>();
        for (var device : devices) {
            String code = device.deviceCode().strip();
            if (code.isBlank() || code.length()>48 || !codes.add(code.toUpperCase(Locale.ROOT))
                || device.quantity()<1 || device.quantity()>1000) throw new ServiceException("设备代码重复或数量无效");
            if (device.id()!=null && (!retained.add(device.id()) || old.stream().noneMatch(line ->
                line.id().equals(device.id()) && line.deviceCode().equals(code)))) throw new ServiceException("明细归属或代码错误");
        }
        for (var line : old) if (!retained.contains(line.id()))
            db.update("DELETE FROM erp_loan_line WHERE loan_id=? AND id=?",id,line.id());
        for (var device : devices) {
            if (device.id()==null) db.update("INSERT INTO erp_loan_line(id,loan_id,device_code,qty) VALUES(?,?,?,?)",
                IdWorker.getId(),id,device.deviceCode().strip(),device.quantity());
            else db.update("UPDATE erp_loan_line SET qty=? WHERE loan_id=? AND id=?",device.quantity(),id,device.id());
        }
    }

    private Map<String,String> snapshot(String status, String purpose, List<Balance> lines) {
        Map<String,String> values = new LinkedHashMap<>();
        values.put("status",status);
        values.put("purpose",purpose);
        for (var line : lines) {
            String prefix = "devices."+line.id()+".";
            values.put(prefix+"deviceCode",line.deviceCode());
            values.put(prefix+"quantity",Integer.toString(line.quantity()));
            values.put(prefix+"remaining",Integer.toString(line.remaining()));
        }
        return values;
    }
}
