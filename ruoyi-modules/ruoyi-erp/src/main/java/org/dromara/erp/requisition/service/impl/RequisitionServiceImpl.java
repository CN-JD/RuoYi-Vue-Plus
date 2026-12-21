package org.dromara.erp.requisition.service.impl;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.requisition.domain.*;
import org.dromara.erp.requisition.domain.bo.*;
import org.dromara.erp.requisition.domain.vo.*;
import org.dromara.erp.requisition.mapper.*;
import org.dromara.erp.requisition.mapper.RequisitionMapper.Header;
import org.dromara.erp.requisition.service.IRequisitionService;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.erp.support.DocumentRows;
import org.dromara.workflow.api.DocumentApproval;
import org.dromara.erp.support.ApprovalPolicy;
import org.dromara.erp.requisition.service.RequisitionWorkflow;
import org.springframework.beans.factory.ObjectProvider;
import org.dromara.system.api.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

import static org.dromara.erp.requisition.domain.RequisitionAction.*;

@Service
@RequiredArgsConstructor
public class RequisitionServiceImpl implements IRequisitionService {
    private final RequisitionMapper documents;
    private final RequisitionItemMapper items;
    private final DocumentRequests requests;
    private final SerialNumberService serial;
    private final UserGroupService groups;
    private final OfficeSupplyCatalog supplies;
    private final ObjectProvider<DocumentApproval> approvals;
    private final ObjectProvider<UserService> users;

    private ApprovalPolicy policy() {
        return RequisitionWorkflow.policy(approvals);
    }

    private java.util.function.Predicate<RequisitionAction> permissions(Operator user, Header doc) {
        var grants = policy().grants(doc.definitionVersion(), doc.id(), user.id(), doc.status());
        return action -> grants.test(action.permission());
    }

    private void progress(Header doc, Operator user, RequisitionAction action, RequisitionActionBo decision) {
        if (!policy().bindings().containsKey(doc.definitionVersion())) return;
        if (!permissions(user,doc).test(action)) throw new ServiceException("不允许办理此任务");
        if (action==EDIT) return;

        policy().progress(doc.definitionVersion(), doc.id(), doc.documentNo(), user.id(), action.permission(),
            decision.opinion(), doc.applicantId(), () -> requests.reviewers("requisition", doc.id(), reviewersFor(doc)));
    }

    private java.util.Set<Long> reviewersFor(Header doc) {
        var members = new HashSet<>(groups.activeMemberIds("ERP_APPROVER"));
        members.retainAll(users.getObject().selectUserIdsByDeptIds(List.of(doc.deptId())));
        return members;
    }

    @Transactional(readOnly = true)
    public RequisitionDetailVo task(Operator user, long taskId, boolean history) {
        var ticket = policy().resolve(taskId, history, user.id(), user::can);
        var doc = documents.find(ticket.documentId(),false);
        boolean member = reviewer(user);
        visible(user,doc,member);
        var row = view(user,doc,member,history);
        ticket.check(row.definitionVersion(), RequisitionWorkflow.active(row.status()), row.allowedActions());
        return new RequisitionDetailVo(row,items.list(doc.id()));
    }

    public List<SupplyVo> supplies() {
        return supplies.available();
    }

    private boolean reviewer(Operator user) {
        return user.admin() || (user.department() > 0 && (user.can("approve") || user.can("reject"))
            && groups.activeMemberIds("ERP_APPROVER").contains(user.id()));
    }

    private boolean reviews(Operator user, Header doc, boolean member) {
        return user.admin() || (member && doc.deptId() == user.department());
    }

    private void visible(Operator user, Header doc, boolean member) {
        if (user.id() != doc.applicantId() && !user.admin() && !user.can("audit")
            && ("DRAFT".equals(doc.status()) || !reviews(user, doc, member))) {
            throw new ServiceException("单据不存在或无权访问");
        }
    }

    private RequisitionVo view(Operator user, Header doc, boolean member) {
        return view(user,doc,member,false);
    }

    private RequisitionVo view(Operator user, Header doc, boolean member, boolean readOnly) {
        var actions = readOnly ? List.<String>of() : Arrays.stream(values()).filter(action -> user.can(action.permission())
            && action.allowed(doc.definitionVersion(), doc.status(), doc.applicantId() == user.id(), reviews(user, doc, member)))
            .filter(permissions(user,doc))
            .map(RequisitionAction::permission).toList();
        return new RequisitionVo(doc.id(), doc.documentNo(), doc.applicantId(), doc.applicantName(), doc.deptId(),
            doc.applyDate(), doc.reason(), doc.status(), doc.version(), doc.submitTime(), doc.approveBy(), doc.approveTime(), actions, doc.definitionVersion());
    }

    @Transactional(readOnly = true)
    public PageResult<RequisitionVo> list(Operator user, String keyword, String status, int page, int size) {
        DocumentRows.checkPage(page, size);
        boolean member = reviewer(user);
        var result = documents.page(user, member, keyword, status, page, size);
        return PageResult.build(result.getRows().stream().map(d -> view(user, d, member)).toList(), result.getTotal());
    }

    @Transactional(readOnly = true)
    public RequisitionDetailVo detail(Operator user, long id) {
        Header doc = documents.find(id, false);
        boolean member = reviewer(user);
        visible(user, doc, member);
        return new RequisitionDetailVo(view(user, doc, member), items.list(id));
    }

    public List<Long> reviewers(Operator user, long id) {
        if (!user.can("history")) throw new ServiceException("无历史权限");
        var doc = documents.find(id, false);
        visible(user, doc, reviewer(user));
        return RequisitionWorkflow.policy(approvals).reviewers(doc.definitionVersion(), id, doc.applicantId(),
            doc.status(), () -> reviewersFor(doc));
    }

    public List<RequisitionHistoryVo> history(Operator user, long id) {
        if (!user.can("history")) throw new ServiceException("无历史查看权限");
        visible(user, documents.find(id, false), reviewer(user));
        return documents.history(id);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED, rollbackFor = Exception.class)
    public RequisitionResult save(Operator user, String key, Long id, RequisitionSaveBo data) {
        if ((id == null) != (data.version() == null)) throw new ServiceException("请核对单据版本");
        var limits = RequisitionStorage.ITEMS;
        if (data.items() == null || data.items().size() < limits.minimum() || data.items().size() > limits.maximum()) {
            throw new ServiceException("明细数量无效");
        }
        if (data.applyDate() == null || data.reason() == null || data.reason().isBlank()
            || data.reason().length() > RequisitionStorage.MODEL.number("/entities/request/fields/reason/maxLength")) {
            throw new ServiceException("申请日期或领用事由无效");
        }
        int min = RequisitionStorage.MODEL.number("/entities/line/fields/quantity/min");
        int max = RequisitionStorage.MODEL.number("/entities/line/fields/quantity/max");
        for (var item : data.items()) {
            if (item == null || item.quantity() == null || item.quantity() < min || item.quantity() > max
                || item.itemCode() == null || item.itemCode().isBlank()) throw new ServiceException("明细物品或数量无效");
        }
        return execute(user, key, id, id == null ? ADD : EDIT, data, null);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED, rollbackFor = Exception.class)
    public RequisitionResult transition(Operator user, String key, long id, RequisitionAction action, RequisitionActionBo data) {
        if (action == ADD || action == EDIT) throw new ServiceException("无效操作");
        if (data == null || data.version() == null || data.version() < 1) throw new ServiceException("请核对单据版本");
        if (data.opinion() != null && data.opinion().length() >
            RequisitionStorage.MODEL.number("/lifecycle/inputs/decision/fields/opinion/maxLength")) {
            throw new ServiceException("意见超长");
        }
        return execute(user, key, id, action, null, data);
    }

    private RequisitionResult execute(Operator user, String key, Long id, RequisitionAction action,
                                      RequisitionSaveBo data, RequisitionActionBo decision) {
        if (!user.can(action.permission())) throw new ServiceException("无操作权限");
        boolean member = reviewer(user);
        if (id != null) {
            Header target = documents.find(id, false);
            visible(user, target, member);
            if (action.approval() && (!reviews(user, target, member) || target.applicantId() == user.id())) {
                throw new ServiceException("无审批权限");
            }
        }
        var payload = List.of(id == null ? 0L : id, data == null ? decision : data);
        var receipt = requests.execute(user.id(), "requisition." + action.permission(), key, payload, () -> {
            long docId = id == null ? IdWorker.getId() : id;
            Header old = id == null ? null : documents.find(docId, true);
            String from = old == null ? null : old.status();
            int release = requests.definitionVersion("requisition", old == null ? null : old.definitionVersion());
            String next = action.next(release, from);
            String number;
            int version;
            if (old == null) {
                number = serial.next(RequisitionStorage.MODEL.value("/execution/serial/rule"));
                version = 1;
                documents.insert(docId, number, user, data, release);
            } else {
                if (!action.allowed(release, from, old.applicantId() == user.id(), reviews(user, old, member))) {
                    throw new ServiceException("当前状态或操作人不允许此操作");
                }
                if (action.requiresOpinion(release) && (decision.opinion() == null || decision.opinion().isBlank())) {
                    throw new ServiceException(switch (action) {
                        case SUBMIT -> "请输入提交说明";
                        case REJECT -> "请输入驳回原因";
                        default -> "请输入审批意见";
                    });
                }
                int expected = data == null ? decision.version() : data.version();
                number = old.documentNo();
                version = expected + 1;
                if (expected != old.version()) throw new ServiceException("单据版本冲突，请刷新后重试");
                progress(old,user,action,decision);
                documents.update(old, expected, action, user, data);
            }
            var before = new TreeMap<String,String>();
            var after = new TreeMap<String,String>();
            if (old != null) before.put("status", from);
            after.put("status", next);
            if (data != null) {
                if (old != null) {
                    before.put("reason", old.reason());
                    before.put("applyDate", old.applyDate());
                }
                after.put("reason", data.reason());
                after.put("applyDate", data.applyDate().toString());
                saveRows(docId, data.items(), before, after);
            }
            return requests.finish("requisition", new DocumentRequests.Receipt(docId, number, version, next),
                action.name(), from, user.id(), user.name(), decision == null ? null : decision.opinion(), before, after);
        });
        return new RequisitionResult(receipt.id(), receipt.number(), receipt.version(), receipt.status());
    }

    private void saveRows(long id, List<RequisitionItemBo> rows, Map<String,String> before, Map<String,String> after) {
        var originals = items.list(id).stream().collect(Collectors.toMap(RequisitionItemVo::id, Function.identity()));
        var catalog = rows.stream().anyMatch(row -> row.id() == null)
            ? supplies().stream().collect(Collectors.toMap(SupplyVo::itemCode, Function.identity()))
            : Map.<String, SupplyVo>of();
        var codes = new HashSet<String>();
        var retained = new HashSet<Long>();
        var next = new ArrayList<RequisitionItemVo>();
        for (var row : rows) {
            if (!codes.add(row.itemCode())) throw new ServiceException("物品重复");
            int line = next.size() + 1;
            if (row.id() == null) {
                var supply = catalog.get(row.itemCode());
                if (supply == null) throw new ServiceException("无效的物品或分类");
                next.add(new RequisitionItemVo(IdWorker.getId(), line, supply.categoryCode(), supply.itemCode(),
                    supply.itemName(), supply.specification(), supply.unit(), row.quantity()));
            } else {
                var old = originals.get(row.id());
                if (old == null || !retained.add(row.id()) || !old.itemCode().equals(row.itemCode())) {
                    throw new ServiceException("明细不属于本单据、重复或物品已被替换");
                }
                next.add(new RequisitionItemVo(old.id(), line, old.categoryCode(), old.itemCode(),
                    old.itemName(), old.specification(), old.unit(), row.quantity()));
            }
        }
        for (var old : originals.values()) {
            auditLine(before, old);
            if (!retained.contains(old.id())) items.remove(id, old.id());
        }
        for (var row : next) {
            var old = originals.get(row.id());
            if (old != null && old.lineNo() != row.lineNo()) items.park(id, row.id());
        }
        for (var row : next) {
            auditLine(after, row);
            if (!originals.containsKey(row.id())) items.insert(id, row);
            else if (!row.equals(originals.get(row.id()))) items.update(id, row);
        }
    }

    private void auditLine(Map<String,String> fields, RequisitionItemVo row) {
        fields.put("item." + row.id(), row.lineNo() + ":" + row.itemCode() + ":" + row.quantity());
    }
}
