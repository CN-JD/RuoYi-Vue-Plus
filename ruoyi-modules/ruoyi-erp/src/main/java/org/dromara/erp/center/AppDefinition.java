package org.dromara.erp.center;

import org.dromara.common.core.exception.ServiceException;
import tools.jackson.databind.json.JsonMapper;
import java.util.*;
import java.time.LocalDate;
import java.math.BigDecimal;

public record AppDefinition(String title, String description, List<Field> fields, int nativeVersion,
                            String stage, List<String> reviewers, boolean opinionRequired, boolean allowReturn, List<ReviewPlan.Step> steps, FlowCanvas canvas) {
    List<ReviewPlan.Step> planned() {
        return canvas==null ? steps : canvas.compile().stream().map(FlowCanvas.Entry::step).toList();
    }
    public record Field(String key, String label, String type, boolean required, List<String> options) {}
    static final JsonMapper JSON = JsonMapper.builder().build();
    public static AppDefinition read(String text) {
        return text == null ? null : JSON.readValue(text, AppDefinition.class);
    }
    String encode() { return JSON.writeValueAsString(this); }
    public static void check(boolean ok, String message) {
        if (!ok) throw new ServiceException(message);
    }
    static void label(String value, int max) {
        check(value != null && !value.isBlank() && value.length() <= max && !value.matches("(?s).*[<>$#{}].*"), "名称为空、过长或包含保留字符");
    }

    void validate(AppDefinition base, Set<String> eligible) {
        label(title,40);
        label(stage,32);
        check(description != null && description.length() <= 300, "说明最多 300 字");
        check(reviewers != null && reviewers.size() <= 50 && new HashSet<>(reviewers).size()==reviewers.size()
            && eligible.containsAll(reviewers), "审批人不在可用范围内");
        check(fields != null && !fields.isEmpty() && fields.size() <= 40, "请配置 1 至 40 个字段");
        Set<String> keys=new HashSet<>(), names=new HashSet<>();
        for (Field f:fields) {
            check(f!=null && f.key()!=null && f.key().matches("[a-zA-Z][a-zA-Z0-9_]{0,39}") && !Set.of("constructor","prototype","__proto__").contains(f.key()) && keys.add(f.key()),"字段标识重复或无效");
            label(f.label(),32);
            check(names.add(f.label().strip()), "字段名称重复");
            if (base != null) {
                check(base.fields.stream().anyMatch(old -> old.key.equals(f.key) && old.type.equals(f.type)
                    && old.required==f.required && Objects.equals(old.options,f.options)), "不能改变原生字段契约");
            } else {
                check(f.type!=null && Set.of("text","textarea","number","date","select","amountLines").contains(f.type), "不支持的字段类型");
                check(!"amountLines".equals(f.type) || f.required,"金额明细必须为必填字段");
                check(f.options!=null && f.options.size()<=30, "选项最多 30 个");
                if ("select".equals(f.type)) {
                    check(f.options.size()>=2 && new HashSet<>(f.options).size()==f.options.size(), "请填写至少两个不同选项");
                    f.options.forEach(item->label(item,40));
                } else check(f.options.isEmpty(),"普通字段不接受选项");
            }
        }
        if (canvas!=null) {
            check(base==null && steps==null && reviewers.isEmpty() && nativeVersion==0,"画布仅用于常规应用");
            canvas.validate(this,eligible);
            return;
        }
        if (steps != null) {
            check(base==null && reviewers.isEmpty(),"多级流程仅用于常规应用");
            ReviewPlan.validate(this,eligible);
            return;
        }
        if (base!=null) {
            check(fields.size()==base.fields.size() && base.stage.equals(stage) && base.allowReturn==allowReturn
                && base.opinionRequired==opinionRequired, "原生流程规则须切换已部署版本");
        } else check(nativeVersion==0 && !reviewers.isEmpty(), "请配置审批人");
    }

    // Only the submitted rows are stored. Guards receive their exact sum, never a browser total.
    record Values(Map<String,Object> form, Map<String,String> conditions) {}

    Values values(Map<String,?> input) {
        check(input!=null, "缺少表单内容");
        Map<String,Object> data=new LinkedHashMap<>();
        Map<String,String> conditions=new HashMap<>();
        for (Field f:fields) {
            Object raw=input.get(f.key);
            if ("amountLines".equals(f.type)) {
                var lines=AmountLines.parse(f.label,raw);
                data.put(f.key,lines.rows());
                conditions.put(f.key,lines.total());
                continue;
            }
            check(raw==null || raw instanceof String || raw instanceof Number || raw instanceof Boolean, f.label+"格式错误");
            String value=Objects.toString(raw,"").strip();
            check(!value.isEmpty() || !f.required, "请填写"+f.label);
            check(value.length()<=("textarea".equals(f.type)?1000:200), f.label+"内容过长");
            if (!value.isEmpty()) {
                try {
                    switch(f.type) {
                        case "select" -> check(f.options.contains(value), f.label+"选项无效");
                        case "number" -> {
                            check(value.matches("-?[0-9]{1,15}(\\.[0-9]{1,6})?"), f.label+"数字格式错误");
                            value=new BigDecimal(value).toPlainString();
                        }
                        case "date" -> LocalDate.parse(value);
                        default -> { }
                    }
                } catch (java.time.DateTimeException e) { throw new ServiceException(f.label+"日期格式错误"); }
            }
            data.put(f.key,value);
            conditions.put(f.key,value);
        }
        check(data.keySet().containsAll(input.keySet()), "存在未声明的字段");
        return new Values(data,conditions);
    }
}
