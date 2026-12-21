package org.dromara.erp.repair;

import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.common.satoken.utils.LoginHelper;
import org.dromara.erp.center.AppDefinition;
import org.dromara.erp.center.RequestEffect;
import org.dromara.erp.center.RequestService;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.system.api.ApproverDirectory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import static org.dromara.erp.center.AppDefinition.check;

/** The device row is shared across releases and applications. Approval owns the initial reservation. */
@Service
@RequiredArgsConstructor
@Transactional(propagation = Propagation.MANDATORY)
public class RepairService implements RequestEffect {
    private final JdbcTemplate db;
    private final DocumentRequests intents;

    private final ApproverDirectory directory;
    public static final String ACCEPT_PERMISSION = "biz:apps:accept";

    private record Fields(String device, String fault, int policy) {}

    @Override
    public void checkActivation(String code, int target) {
        int bound = db.queryForObject("SELECT COUNT(*) FROM erp_repair_binding WHERE code=?", Integer.class, code);
        int snapshots = db.queryForObject("SELECT COUNT(*) FROM erp_repair_release WHERE code=?", Integer.class, code);
        if (bound == 0 && snapshots == 0) return;
        check(bound == 1 && snapshots == db.queryForObject("SELECT COUNT(*) FROM biz_release WHERE code=?", Integer.class, code)
            && !release(code, target).isEmpty(), "维修规则快照不完整，无法切换");
    }

    private boolean eligible(String permission) {
        return LoginHelper.isSuperAdmin() || directory.eligible(permission, LoginHelper.getUserId());
    }

    private static int minimum(int policy) {
        check(policy == 1 || policy == 2, "不支持的维修规则");
        return policy == 2 ? 8 : 1;
    }

    @Override
    public void bind(String code, int version, AppDefinition definition) {
        var bindings = db.query("SELECT device_field,fault_field,policy_version FROM erp_repair_binding WHERE code=?",
            (rs, i) -> new Fields(rs.getString(1), rs.getString(2), rs.getInt(3)), code);
        int previous = db.queryForObject("SELECT COUNT(*) FROM erp_repair_release WHERE code=?", Integer.class, code);
        if (bindings.isEmpty() && previous == 0) return;
        check(!bindings.isEmpty() && previous == version - 1, "报修绑定必须从首版开始并持续保留");
        var fields = bindings.getFirst();
        for (String key : List.of(fields.device, fields.fault)) {
            check(definition.fields().stream().anyMatch(f -> key.equals(f.key()) && f.required() && "text".equals(f.type())),
                "请保留设备编号和故障描述两个必填文本字段");
        }
        db.update("INSERT INTO erp_repair_release(code,version,device_field,fault_field,policy_version) VALUES(?,?,?,?,?)",
            code, version, fields.device, fields.fault, fields.policy);
    }

    private List<Fields> release(String code, int version) {
        var rules = db.query("SELECT device_field,fault_field,policy_version FROM erp_repair_release WHERE code=? AND version=?",
            (rs, i) -> new Fields(rs.getString(1), rs.getString(2), rs.getInt(3)), code, version);
        if (rules.isEmpty()) {
            check(db.queryForObject("SELECT COUNT(*) FROM erp_repair_binding WHERE code=?", Integer.class, code) == 0,
                "缺少维修规则快照");
        }
        return rules;
    }

    @Override
    public void validate(String code, int version, Map<String,Object> values, long applicant) {
        for (var fields : release(code, version)) {
            String device = (String) values.get(fields.device);
            check(device.matches("[A-Z0-9_-]{1,40}") && db.queryForObject(
                "SELECT COUNT(*) FROM erp_repair_device WHERE device=? AND technician<>?", Integer.class, device, applicant) == 1,
                "设备编号无效或维修员与报修人相同");
        }
    }

    @Override
    public void approved(RequestService.Row row, Map<String,Object> values) {
        for (var fields : release(row.code(), row.version())) {
            String device = (String) values.get(fields.device);
            check(db.update("UPDATE erp_repair_device SET active_request=? WHERE device=? AND active_request IS NULL",
                row.id(), device) == 1, "设备已有未结案报修，请稍后重试");
            check(db.update("""
                INSERT INTO erp_repair_job(request_id,device,fault,technician,state,revision)
                SELECT r.id,d.device,?,d.technician,'OPEN',1 FROM erp_repair_device d
                JOIN biz_request r ON r.id=d.active_request WHERE d.device=? AND d.technician<>r.applicant_id
                """, values.get(fields.fault), device) == 1, "维修员与报修人必须不同");
            record(row.id(), 1, "open", "");
        }
    }

    public record Event(String action, String actor, String note, String time) {}
    public record Job(String id, String device, String fault, String state, int revision, int releaseVersion, int policyVersion, int resultMinimum, boolean canAccept, List<String> actions, List<Event> history) {}
    public record Command(long id, int revision, String action, String note) {}

    private List<String> actions(String state, boolean assigned, boolean mine) {
        return switch (state) {
            case "OPEN" -> assigned ? List.of("claim") : List.of();
            case "WORKING" -> assigned ? List.of("finish") : List.of();
            case "VERIFY" -> mine ? List.of("rework", "accept") : List.of();
            default -> List.of();
        };
    }

    private static final String JOBS = """
        SELECT j.*,r.applicant_id,r.release_version,p.policy_version
        FROM erp_repair_job j JOIN biz_request r ON r.id=j.request_id
        LEFT JOIN erp_repair_release p ON p.code=r.code AND p.version=r.release_version
        """;

    @Transactional(readOnly = true)
    public List<Job> list(boolean repair, boolean apply) {
        long actor = LoginHelper.getUserId();
        boolean technician = repair && eligible("biz:apps:repair");
        boolean applicant = apply && eligible("biz:apps:apply");
        boolean qualified = applicant && eligible(ACCEPT_PERMISSION);
        var jobs = db.query(JOBS + """
            WHERE (j.technician=? AND ?) OR (r.applicant_id=? AND ?)
            ORDER BY j.state='CLOSED',j.request_id DESC
            """, (rs, i) -> new Job(rs.getString("request_id"), rs.getString("device"), rs.getString("fault"),
            rs.getString("state"), rs.getInt("revision"), rs.getInt("release_version"), rs.getInt("policy_version"),
            minimum(rs.getInt("policy_version")), applicant && rs.getLong("applicant_id") == actor
                && (rs.getInt("policy_version") == 1 || qualified), actions(rs.getString("state"),
                technician && rs.getLong("technician") == actor, applicant && rs.getLong("applicant_id") == actor
                    && (rs.getInt("policy_version") == 1 || qualified)),
            new java.util.ArrayList<>()), actor, technician, actor, applicant);
        if (!jobs.isEmpty()) {
            var byId = new java.util.HashMap<String,Job>();
            jobs.forEach(job -> byId.put(job.id, job));
            db.query("""
                SELECT e.* FROM erp_repair_event e JOIN erp_repair_job j ON e.request_id=j.request_id
                JOIN biz_request r ON r.id=j.request_id
                WHERE (j.technician=? AND ?) OR (r.applicant_id=? AND ?) ORDER BY e.request_id,e.revision
                """, rs -> {
                    byId.get(rs.getString("request_id")).history.add(new Event(rs.getString("action_code"),
                        rs.getString("actor_id"), rs.getString("note"), rs.getString("created_at")));
                }, actor, technician, actor, applicant);
        }
        return jobs;
    }

    @Transactional
    public DocumentRequests.Receipt act(Command cmd, String key, boolean repair, boolean apply) {
        long actor = LoginHelper.getUserId();
        check(cmd.action != null, "未知维修操作");
        boolean work = Set.of("claim","finish").contains(cmd.action);
        check(work ? repair : apply, "无办理权限");
        record Locked(int policy, int revision, String state) {}
        var rows = db.query(JOBS + " WHERE j.request_id=? FOR UPDATE OF j", (rs, i) -> {
            check(rs.getLong(work ? "technician" : "applicant_id") == actor, "当前不可办理");
            return new Locked(rs.getInt("policy_version"), rs.getInt("revision"), rs.getString("state"));
        }, cmd.id);
        check(rows.size() == 1, "当前不可办理");
        var job = rows.getFirst();
        int min = minimum(job.policy());
        // Authorize before looking up a receipt. Version and state apply only to new commands.
        check(eligible(work ? "biz:apps:repair" : "biz:apps:apply"), "当前无办理权限");
        if (!work && job.policy() == 2) check(eligible(ACCEPT_PERMISSION), "当前无维修验收资格");
        return intents.execute(actor, "repair.act", key, cmd, () -> {
            check(job.revision() == cmd.revision, "维修单已更新，请刷新");
            check(actions(job.state(), work, !work).contains(cmd.action), "当前不可办理");
            String note = cmd.note == null ? "" : cmd.note.strip();
            check(note.length() <= 500 && (!Set.of("finish","rework").contains(cmd.action) || !note.isBlank()),
                "请填写维修结果或返修原因，最多 500 字");
            if ("finish".equals(cmd.action)) {
                check(note.codePointCount(0, note.length()) >= min, "维修结果至少 " + min + " 个字");
            }
            String state = switch (cmd.action) {
                case "claim", "rework" -> "WORKING";
                case "finish" -> "VERIFY";
                case "accept" -> "CLOSED";
                default -> throw new ServiceException("未知维修操作");
            };
            check(db.update("UPDATE erp_repair_job SET state=?,revision=revision+1 WHERE request_id=? AND revision=?",
                state, cmd.id, cmd.revision) == 1, "维修单已更新");
            if ("CLOSED".equals(state)) {
                check(db.update("UPDATE erp_repair_device SET active_request=NULL WHERE active_request=?", cmd.id) == 1,
                    "设备占用与维修单不一致");
            }
            record(cmd.id, cmd.revision + 1, cmd.action, note);
            return new DocumentRequests.Receipt(cmd.id, Long.toString(cmd.id), cmd.revision + 1, state);
        });
    }

    private void record(long id, int revision, String action, String note) {
        db.update("INSERT INTO erp_repair_event(request_id,revision,action_code,actor_id,note) VALUES(?,?,?,?,?)",
            id, revision, action, LoginHelper.getUserId(), note);
    }
}
