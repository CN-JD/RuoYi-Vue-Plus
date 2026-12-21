package org.dromara.erp.requisition.domain;

import org.dromara.erp.requisition.mapper.RequisitionStorage;
import org.dromara.erp.support.model.DocumentModel;
import java.util.Set;
import java.util.Locale;

public enum RequisitionAction {
    ADD("create", "save"),
    EDIT("role:owner", "save"),
    SUBMIT("role:owner", "decision"),
    WITHDRAW("role:owner", "decision"),
    APPROVE("policy:reviewOther", "decision"),
    REJECT("policy:reviewOther", "decision"),
    VOID("role:owner", "decision");

    private final java.util.Map<Integer, DocumentModel.Transition> rules;

    RequisitionAction(String guard, String input) {
        var compiled = new java.util.HashMap<Integer, DocumentModel.Transition>();
        RequisitionStorage.RELEASES.forEach((version, model) -> {
            var rule = model.transition(permission());
            if (("create".equals(guard) && !"DRAFT".equals(rule.target()))
                || !guard.equals(rule.guard()) || !input.equals(rule.input())
                || !Set.of("opinion").containsAll(rule.nonBlank())) {
                throw new IllegalStateException("未绑定的动作约束 " + name());
            }
            compiled.put(version, rule);
        });
        rules = java.util.Map.copyOf(compiled);
    }

    private DocumentModel.Transition rule(int version) {
        var rule = rules.get(version);
        if (rule == null) throw new IllegalStateException("未部署的领用定义版本 " + version);
        return rule;
    }

    public boolean requiresOpinion(int version) {
        return rule(version).nonBlank().contains("opinion");
    }

    public String permission() {
        return name().toLowerCase(Locale.ROOT);
    }

    public boolean approval() {
        return "policy:reviewOther".equals(rule(1).guard());
    }

    public boolean allowed(int version, String status, boolean owner, boolean reviewer) {
        return rule(version).sources().contains(status) && (approval() ? reviewer && !owner : owner);
    }

    public String next(int version, String status) {
        return rule(version).next(status);
    }
}
