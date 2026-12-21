package org.dromara.erp.support;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import org.dromara.system.api.ChangeRecorder;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.exception.ServiceException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

@Repository
@RequiredArgsConstructor
public class DocumentRequests {
    private final JdbcTemplate db;
    private final ChangeRecorder changes;
    private static final JsonMapper JSON = JsonMapper.builder().findAndAddModules().build();

    public record Receipt(long id, String number, int version, String status) {}

    /** Check the command envelope before claiming an idempotency key. */
    public static void checkCommand(boolean permitted, String action, Long id, Integer version) {
        if (!permitted || (id == null) != "add".equals(action) || (id == null) != (version == null))
            throw new ServiceException("动作或版本无效");
    }

    /** Only for a fresh update, after loading the locked row. Replays never enter this check. */
    public static void checkUpdate(int stored, int expected, List<String> allowed, String action) {
        if (stored != expected) throw new ServiceException("版本冲突，请刷新后重试");
        if (!allowed.contains(action)) throw new ServiceException("当前单据不允许此操作");
    }

    /** Lock the release only for creation. Existing documents retain their stored version. */
    @Transactional(propagation = Propagation.MANDATORY)
    public int definitionVersion(String type, Integer stored) {
        if (stored != null) return stored;
        return db.queryForObject("SELECT active_version FROM erp_document_release WHERE document_type=? FOR UPDATE",
            Integer.class, type);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public Receipt finish(String type, Receipt result, String action, String from, long operatorId,
                          String operatorName, String opinion, Map<String,String> before, Map<String,String> after) {
        db.update("""
            INSERT INTO erp_document_history(id,document_type,document_id,version,action_code,from_status,to_status,
                operator_id,operator_name,opinion) VALUES(?,?,?,?,?,?,?,?,?,?)
            """, IdWorker.getId(), type, result.id(), result.version(), action, from, result.status(),
            operatorId, operatorName, opinion);
        if (result.version() == 1) {
            db.update("""
                INSERT INTO biz_document_binding(code,document_id,version)
                SELECT code,?,active_version FROM biz_application WHERE code=? AND active_version>0
                """,result.id(),type);
        }
        changes.record(type, result.number(), operatorName, before, after);
        return result;
    }

    /** An application release can narrow the native group, never grant membership. */
    public java.util.Collection<Long> reviewers(String type, long id, java.util.Collection<Long> eligible) {
        var configs = db.queryForList("""
            SELECT r.definition FROM biz_document_binding b JOIN biz_release r
            ON r.code=b.code AND r.version=b.version WHERE b.code=? AND b.document_id=?
            """,String.class,type,id);
        if (configs.isEmpty()) return eligible;
        var selected = org.dromara.erp.center.AppDefinition.read(configs.getFirst()).reviewers();
        return selected.isEmpty() ? eligible : eligible.stream().filter(user -> selected.contains(user.toString())).toList();
    }

    /** The unique row serializes retries across JVMs. A failed command rolls back its claim. */
    @Transactional(propagation = Propagation.MANDATORY)
    public Receipt execute(long actor, String operation, String key, Object payload, Supplier<Receipt> command) {
        if (key == null || !key.matches("[a-z0-9_-]{16,64}")) throw new ServiceException("无效的业务请求号");
        String hash;
        try {
            hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(JSON.writeValueAsBytes(payload)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
        db.update("INSERT INTO erp_idempotency(operator_id,operation_code,request_id,request_hash) VALUES(?,?,?,?) "
            + "ON DUPLICATE KEY UPDATE request_id=request_id", actor, operation, key, hash);
        String where = " WHERE operator_id=? AND operation_code=? AND request_id=?";
        Receipt previous = db.queryForObject("SELECT * FROM erp_idempotency" + where + " FOR UPDATE", (rs, i) -> {
            if (!hash.equals(rs.getString("request_hash"))) throw new ServiceException("请求号已用于不同的业务内容");
            if (rs.getObject("document_id") == null) return null;
            return new Receipt(rs.getLong("document_id"), rs.getString("document_no"),
                rs.getInt("result_version"), rs.getString("result_status"));
        }, actor, operation, key);
        if (previous != null) return previous;
        Receipt result = command.get();
        db.update("UPDATE erp_idempotency SET document_id=?,document_no=?,result_version=?,result_status=?" + where,
            result.id(), result.number(), result.version(), result.status(), actor, operation, key);
        return result;
    }
}
