package org.dromara.erp.support;

import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.support.model.DocumentModel;
import org.dromara.workflow.api.DocumentApproval;
import org.dromara.workflow.api.DocumentApproval.*;
import org.springframework.beans.factory.ObjectProvider;

import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import java.util.function.Supplier;

/** Intersect business grants with the bound review stage. Fulfilment stays outside this policy. */
public record ApprovalPolicy(String type, String draftState, String editAction, Map<Integer, Binding> bindings,
                             Map<String, Operation> operations, ObjectProvider<DocumentApproval> provider) {
    private DocumentApproval engine() {
        var engine = provider.getIfAvailable();
        if (engine == null) throw new ServiceException("审批服务未启用");
        return engine;
    }

    public Predicate<String> grants(int version, long id, long actor, String status) {
        Binding binding = bindings.get(version);
        if (binding == null) return action -> true;
        var engine = provider.getIfAvailable();
        if (engine == null) return action -> false;
        Access grant = engine.access(binding, id, actor);
        boolean writable = grant == Access.APPLICATION || (grant == Access.UNSTARTED && draftState.equals(status));
        return action -> {
            if (action.equals(editAction)) return writable;
            Operation operation = operations.get(action);
            if (operation == null) return false;
            return switch (operation) {
                case ACCEPT, RETURN -> grant == Access.REVIEW;
                case WITHDRAW -> grant == Access.RECALL;
                case SUBMIT, VOID -> writable;
            };
        };
    }

    public List<Long> reviewers(int version, long id, long owner, String status,
                                Supplier<? extends Collection<Long>> candidates) {
        Binding binding = bindings.get(version);
        if (binding != null) return engine().assignees(binding, id);
        if (!"PENDING".equals(status)) return List.of();
        return candidates.get().stream().filter(user -> user != owner).distinct().toList();
    }

    public void progress(int version, long id, String number, long actor, String action, String opinion,
                         long owner, Supplier<? extends Collection<Long>> reviewers) {
        Binding binding = bindings.get(version);
        if (binding == null) return;
        Operation operation = operations.get(action);
        if (operation == null) throw new ServiceException("无效的审批动作");
        Set<Long> candidates = new HashSet<>();
        if (operation == Operation.SUBMIT) {
            candidates.addAll(reviewers.get());
            candidates.remove(owner);
        }
        engine().execute(new Request(binding, id, number, actor, operation, opinion, Set.copyOf(candidates)));
    }

    /** Standard owner/reviewer guard. A native input still needs its own action and state grants. */
    public List<String> reviewActions(DocumentModel model, int version, long id, String status,
                                      long actor, long owner, boolean reviewer, Predicate<String> can,
                                      Set<String> nativeInputs) {
        var permitted = grants(version, id, actor, status);
        return model.rowActions().stream().filter(can).filter(key -> {
            var step = model.transition(key);
            if (!step.sources().contains(status)) return false;
            boolean authorized = switch (step.guard()) {
                case "role:owner" -> owner == actor;
                case "policy:reviewOther" -> reviewer && owner != actor;
                default -> false;
            };
            return authorized && (nativeInputs.contains(step.input()) || permitted.test(key));
        }).toList();
    }

    public record Task(long documentId, int version, boolean history) {
        public void check(int storedVersion, boolean active, List<String> actions) {
            if (storedVersion != version) throw new ServiceException("流程与单据版本不匹配");
            if (history ? !actions.isEmpty() : !active || actions.isEmpty())
                throw new ServiceException("当前节点不可办理");
        }
    }

    public Task resolve(long taskId, boolean history, long actor, Predicate<String> can) {
        if (!can.test("query") || (history && !can.test("history"))) throw new ServiceException("无查看权限");
        Ticket ticket = engine().resolve(type, taskId, history, actor);
        Binding binding = bindings.get(ticket.version());
        if (binding == null || !type.equals(binding.type())
            || !Set.of(binding.applicationNode(), binding.reviewNode()).contains(ticket.node()))
            throw new ServiceException("流程与单据不匹配");
        return new Task(ticket.documentId(), ticket.version(), history);
    }
}
