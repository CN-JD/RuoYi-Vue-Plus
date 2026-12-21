package org.dromara.workflow.service;

import lombok.RequiredArgsConstructor;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.workflow.common.ConditionalOnEnable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import java.util.Locale;

/** Generic task screens must not commit part of a managed business transaction. */
@Component
@ConditionalOnEnable
@RequiredArgsConstructor
public class ManagedDocumentGuard {
    private final JdbcTemplate db;

    public void business(String key) {
        reject(key != null && key.strip().toLowerCase(Locale.ROOT).startsWith("doc:"));
    }

    public void code(String code) {
        reject(code != null && code.strip().toLowerCase(Locale.ROOT).startsWith("managed_"));
    }

    public void definition(Long id) {
        db.queryForList("SELECT flow_code FROM flow_definition WHERE id=?",String.class,id).forEach(this::code);
    }

    public void instance(Long id) {
        db.queryForList("SELECT business_id FROM flow_instance WHERE id=?",String.class,id).forEach(this::business);
    }

    public void task(Long id) {
        db.queryForList("SELECT instance_id FROM flow_task WHERE id=?",Long.class,id).forEach(this::instance);
    }

    private void reject(boolean controlled) {
        if (controlled) throw new ServiceException("请从绑定的业务单据办理，流程版本由发布清单管理");
    }
}
