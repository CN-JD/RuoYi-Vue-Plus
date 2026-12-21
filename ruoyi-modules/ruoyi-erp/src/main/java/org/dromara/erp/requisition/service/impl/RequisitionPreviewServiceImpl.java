package org.dromara.erp.requisition.service.impl;

import cn.hutool.core.convert.NumberChineseFormatter;
import org.dromara.ai.api.StructuredExtractionService;
import org.dromara.ai.api.StructuredExtractionService.ExtractionRequest;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.common.redis.annotation.RateLimiter;
import org.dromara.erp.requisition.domain.Operator;
import org.dromara.erp.requisition.domain.bo.RequisitionPreviewBo;
import org.dromara.erp.requisition.domain.bo.RequisitionPreviewBo.*;
import org.dromara.erp.requisition.domain.vo.*;
import org.dromara.erp.requisition.domain.vo.RequisitionPreviewVo.*;
import org.dromara.erp.requisition.service.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.*;
import java.util.regex.Pattern;

@Service
public class RequisitionPreviewServiceImpl implements IRequisitionPreviewService {
    private final IRequisitionService documents;
    private final Optional<StructuredExtractionService> model;
    private final boolean enabled;
    private final Set<String> users;

    public RequisitionPreviewServiceImpl(IRequisitionService documents, Optional<StructuredExtractionService> model,
            @Value("${erp.requisition.assistant.enabled:false}") boolean enabled,
            @Value("${erp.requisition.assistant.users:}") String users) {
        this.documents = documents;
        this.model = model;
        this.enabled = enabled;
        this.users = users.isBlank() ? Set.of() : new HashSet<>(List.of(users.trim().split("\\s*,\\s*")));
    }

    public boolean available(Operator user) {
        return enabled && user.can("list") && user.can("add") && (users.isEmpty() || users.contains(Long.toString(user.id())));
    }

    @RateLimiter(key = "#user.id()", count = 10, time = 60, message = "预览过于频繁，请稍后再试或手工填写")
    public RequisitionPreviewVo preview(Operator user, RequisitionPreviewBo request) {
        if (!available(user)) throw new ServiceException("领用助手未开放");
        var catalog = documents.supplies();
        var work = new Proposal(catalog, request.base());
        if (catalog.isEmpty()) {
            work.issue("NO_CATALOG", "", "当前没有可选办公用品，请联系管理员");
            return work.result(request, "MANUAL");
        }
        String text = request.text().strip();
        for (String part : text.split("[，,、。；;\\n]+|以及|还有|和|并且")) {
            if (!part.isBlank()) work.parse(part.strip());
        }
        // A model may segment a complex sentence, but cannot supply values or drop fragments.
        if (model.isPresent() && work.issues.stream().anyMatch(i -> i.code().equals("UNKNOWN_ITEM"))) {
            try {
                var spans = model.get().extract(new ExtractionRequest("erp.requisition.create.v1", text, List.of("ITEM","REASON","SEP")));
                var alternate = new Proposal(catalog, request.base());
                var covered = new StringBuilder();
                for (var span : spans) {
                    covered.append(span.evidence());
                    switch (span.label()) {
                        case "SEP" -> {
                            if (!span.evidence().matches("[，,、。；;\\s]+|以及|和|还有")) throw new IllegalArgumentException();
                        }
                        case "REASON" -> alternate.reason(span.evidence());
                        case "ITEM" -> alternate.parse(span.evidence());
                        default -> throw new IllegalArgumentException();
                    }
                }
                if (text.contentEquals(covered) && alternate.issues.isEmpty() && !alternate.changes.isEmpty()) work = alternate;
            } catch (RuntimeException ignored) {
                // Retain the local result without logging the original request.
            }
        }
        if (work.reason == null || work.reason.isBlank()) work.issue("REASON_REQUIRED", "", "请填写领用事由");
        if (request.base().applyDate() == null) work.issue("DATE_REQUIRED", "", "请选择申请日期");
        if (work.rows.isEmpty()) work.issue("ITEM_REQUIRED", "", "请至少选择一种物品");
        for (Line row : work.rows.values()) {
            if (row.quantity() == null) work.issue("QUANTITY_REQUIRED", row.itemCode(), "请填写数量", row.itemCode());
        }
        if (work.changes.isEmpty() && work.issues.isEmpty()) work.issue("CLARIFY", text, "请说明需要修改的内容");
        return work.result(request, work.issues.isEmpty() ? "READY" : "NEEDS_INPUT");
    }

    private static final Pattern AMOUNT = Pattern.compile("([0-9]+|[零一二两三四五六七八九十百千万]+)([包支个箱盒本张件打套把只袋瓶卷]?)");
    private static final Pattern PURPOSE = Pattern.compile("^(?:用于|用途|事由|领用事由)(?:改为|改成|是|为|[:：])?");
    private static final Map<String,List<String>> ALIASES = Map.of(
        "P001", List.of("纸","打印纸","A4纸","80gA4打印纸"),
        "P002", List.of("笔","黑色签字笔","黑色笔"), "P003", List.of("蓝色文件夹"));

    private static int number(String token) {
        if (token.matches("[0-9]+")) return Integer.parseInt(token);
        String chinese = token.replace('两','二');
        if (chinese.length() > 14) throw new IllegalArgumentException();
        int n = NumberChineseFormatter.chineseToNumber(chinese);
        String canonical = NumberChineseFormatter.format(n, false);
        if (!canonical.equals(chinese) && !canonical.equals("一" + chinese)) throw new IllegalArgumentException();
        return n;
    }

    private static final class Proposal {
        final List<SupplyVo> catalog;
        final Map<String,Line> rows = new LinkedHashMap<>();
        final List<PreviewChange> changes = new ArrayList<>();
        final List<PreviewIssue> issues = new ArrayList<>();
        final Set<String> touched = new HashSet<>();
        String reason;

        Proposal(List<SupplyVo> catalog, Draft base) {
            this.catalog = catalog;
            reason = base.reason();
            if (catalog.isEmpty()) return;
            for (Line row : base.items()) {
                if (catalog.stream().noneMatch(s -> s.itemCode().equals(row.itemCode())) || rows.putIfAbsent(row.itemCode(), row) != null)
                    throw new ServiceException("请重新核对物品目录和重复行");
            }
        }

        void issue(String code, String text, String message, String... choices) {
            issues.add(new PreviewIssue(code, text, message, List.of(choices)));
        }

        void reason(String raw) {
            String next = PURPOSE.matcher(raw).replaceFirst("").strip();
            if (next.isBlank() || next.length() > 200 || !touched.add("@reason") ||
                next.matches(".*(?:[0-9一二两三四五六七八九十][包支箱个盒]|笔|纸|文件夹|审批|提交|删除).*")) {
                issue("CLARIFY", raw, "请单独核对领用事由");
                return;
            }
            reason = next;
            changes.add(new PreviewChange("SET_REASON", null, raw));
        }

        void parse(String raw) {
            if (PURPOSE.matcher(raw).find() || raw.endsWith("用")) {
                reason(raw);
                return;
            }
            String part = raw.replaceAll("\\s+", "").replaceFirst("^(?:请)?(?:帮我|给我|我要|我需要|需要)?(?:申请)?(?:领用|领取|领)?", "");
            String action = "ADD";
            if (part.matches("^(删除|去掉|移除).+")) {
                action = "REMOVE";
                part = part.substring(2);
            } else if (part.matches(".*(改成|改为|调整为|设为).*")) {
                action = "SET_QTY";
                part = part.replaceFirst("改成|改为|调整为|设为", "");
            } else if (part.matches(".*(再加|增加|追加).*")) {
                action = "INCREMENT";
                part = part.replaceFirst("再加|增加|追加", "");
            }
            for (var supply : catalog) {
                var names = new ArrayList<>(List.of(supply.itemCode(), supply.itemName()));
                names.addAll(ALIASES.getOrDefault(supply.itemCode(), List.of()));
                for (String name : names) {
                    String rest;
                    if (part.startsWith(name)) rest = part.substring(name.length());
                    else if (part.endsWith(name)) rest = part.substring(0, part.length() - name.length());
                    else continue;
                    if (!rest.isEmpty() && !AMOUNT.matcher(rest).matches()) continue;
                    apply(raw, action, supply, rest);
                    return;
                }
            }
            issue("UNKNOWN_ITEM", raw, "请核对物品名称、规格和操作，或手工填写");
        }

        void apply(String raw, String action, SupplyVo supply, String amount) {
            String code = supply.itemCode();
            Line old = rows.get(code);
            if (!touched.add(code) || (old != null && action.equals("ADD"))) {
                issue("DUPLICATE", raw, "物品重复，请明确改成或再加的数量", code);
                return;
            }
            if (old == null && (action.equals("SET_QTY") || action.equals("REMOVE"))) {
                issue("MISSING_ROW", raw, "未找到要修改的原行", code);
                return;
            }
            if (action.equals("REMOVE") && amount.isEmpty()) {
                rows.remove(code);
            } else {
                var match = AMOUNT.matcher(amount);
                if (!match.matches() || action.equals("REMOVE")) {
                    issue("QUANTITY_REQUIRED", raw, "请明确数量或整行删除", code);
                    return;
                }
                if (!match.group(2).isEmpty() && !supply.unit().equals(match.group(2))) {
                    issue("UNIT_MISMATCH", raw, "请按“" + supply.unit() + "”填写数量，无法自动换算", code);
                    return;
                }
                int n;
                try {
                    n = number(match.group(1));
                    if (n < 1 || n > 1000000) throw new IllegalArgumentException();
                    if (action.equals("INCREMENT")) {
                        if (old == null) action = "ADD";
                        else if (old.quantity() == null) throw new IllegalArgumentException();
                        else n += old.quantity().intValueExact();
                    }
                    if (n > 1000000) throw new IllegalArgumentException();
                } catch (RuntimeException ex) {
                    issue("QUANTITY_INVALID", raw, "请用数字填写 1 至 1000000 的整数", code);
                    return;
                }
                rows.put(code, new Line(code, BigDecimal.valueOf(n)));
            }
            changes.add(new PreviewChange(action, code, raw));
        }

        RequisitionPreviewVo result(RequisitionPreviewBo request, String status) {
            var draft = new Draft(request.base().applyDate(), reason, List.copyOf(rows.values()));
            return new RequisitionPreviewVo(request.revision(), UUID.randomUUID().toString(), "1.0", status,
                status.equals("MANUAL") ? null : draft, changes, issues);
        }
    }
}
