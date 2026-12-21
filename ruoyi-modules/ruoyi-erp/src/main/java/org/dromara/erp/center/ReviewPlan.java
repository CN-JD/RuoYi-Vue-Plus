package org.dromara.erp.center;

import org.dromara.workflow.api.DocumentApproval.*;
import java.math.BigDecimal;
import java.util.*;
import static org.dromara.erp.center.AppDefinition.*;

/** A guard splits the path into review and bypass, rejoining before the next step. */
public final class ReviewPlan {
    public record Step(String name, boolean all, String source, List<String> people, Guard guard) {}
    public record Guard(String field, String op, String value) {
        public Guard {
            if ("lt".equals(op)) op="<";
        }
        boolean matches(Map<String,String> values) {
            String actual=values.get(field);
            if (actual==null || actual.isBlank()) return false;
            return switch (op) {
                case "=" -> actual.equals(value);
                case "!=" -> !actual.equals(value);
                case ">=" -> new BigDecimal(actual).compareTo(new BigDecimal(value))>=0;
                case ">" -> new BigDecimal(actual).compareTo(new BigDecimal(value))>0;
                case "<" -> new BigDecimal(actual).compareTo(new BigDecimal(value))<0;
                default -> throw new IllegalArgumentException();
            };
        }
    }
    public record Route(List<Stop> stops,StructuredCanvas.Path path,List<String> closed) {
        public Route(List<Stop> stops) { this(stops,null,List.of()); }
        static Route build(List<Stop> stops,StructuredCanvas.Path path,int revision,List<String> closed) {
            var active=new HashSet<Integer>();
            path.active(active);
            var retained=stops.stream().filter(s->path.contains(s.index())).map(s->
                active.contains(s.index()) && s.since()==null?new Stop(s.index(),s.pending(),revision):s).toList();
            return new Route(retained,path,closed);
        }
        Stop current() { return stops.getFirst(); }
        String encode() { return JSON.writeValueAsString(this); }
        Route advance(AppDefinition d, String actor, boolean approve) {
            return advance(d,actor,approve,current());
        }
        Route advance(AppDefinition d,String actor,boolean approve, Stop stop) {
            return advance(d,actor,approve,stop,1);
        }
        Route advance(AppDefinition d,String actor,boolean approve, Stop stop,int revision) {
            if (!approve) return new Route(List.of());
            var remaining=new ArrayList<>(stops);
            int pos=remaining.indexOf(stop);
            remaining.remove(pos);
            var voters=new ArrayList<>(stop.pending());
            check(voters.remove(actor),"您已办理或不在当前任务中");
            if (d.planned().get(stop.index()).all() && !voters.isEmpty())
                remaining.add(pos,new Stop(stop.index(),voters,stop.since()));
            if(path!=null) {
                var next=remaining.stream().anyMatch(s->s.index()==stop.index())?path:path.finish(stop.index());
                var cancelled=new ArrayList<>(closed);
                var steps=d.planned();
                for(var other:remaining) if(!next.contains(other.index()) && other.since()!=null)
                    cancelled.add(steps.get(other.index()).name());
                return build(remaining,next,revision,cancelled);
            }
            return new Route(remaining);
        }
    }

    static void validate(AppDefinition d, Set<String> eligible) {
        check(d.nativeVersion()==0 && !d.steps().isEmpty() && d.steps().size()<=12,"请设置 1 至 12 个审批节点");
        Set<String> names=new HashSet<>();
        boolean required=false;
        for (Step step:d.steps()) {
            check(step!=null,"无效节点");
            label(step.name(),32);
            check(names.add(step.name().strip()),"审批节点名称不能重复");
            validatePeople(step,eligible);
            Guard g=step.guard();
            if (g==null) { required=true; continue; }
            validateGuard(d,g,step.name());
        }
        check(required,"至少保留一个无条件审批节点");
    }

    static void validatePeople(Step step,Set<String> eligible) {
        boolean dept="department".equals(step.source());
        var people=step.people();
        check(people!=null && (dept ? people.isEmpty() : "fixed".equals(step.source()) && !people.isEmpty()
            && people.size()<=50 && eligible.containsAll(people) && new HashSet<>(people).size()==people.size()),
            step.name()+" 请配置有效审批人");
    }

    static void validateGuard(AppDefinition d, Guard g, String name) {
        var field=d.fields().stream().filter(f->f.key().equals(g.field())).findFirst().orElse(null);
        check(field!=null && g.value()!=null && !g.value().isBlank() && g.value().length()<=40 && g.op()!=null,
            name+" 请检查分支条件与表单字段");
        boolean valid=switch(field.type()) {
            case "number" -> Set.of(">=",">","<").contains(g.op()) && g.value().matches("-?[0-9]{1,15}(\\.[0-9]{1,6})?");
            case "amountLines" -> Set.of(">=",">","<").contains(g.op()) && AmountLines.MONEY.matcher(g.value()).matches();
            case "select" -> Set.of("=","!=").contains(g.op()) && field.options().contains(g.value());
            default -> false;
        };
        check(valid && field.required(),name+" 请检查必填数字、金额明细合计或单选条件");
    }

    static Graph graph(AppDefinition d) {
        if(d.canvas()!=null) return d.canvas().graph(d);
        return new Graph(d.steps().stream().map(s -> {
            Guard g=s.guard();
            String condition=g==null ? null : d.fields().stream().filter(f->f.key().equals(g.field()))
                .findFirst().orElseThrow().label()+" "+g.op()+" "+g.value();
            return new Level(s.name(),s.all(),condition,d.steps().indexOf(s));
        }).toList(),d.allowReturn(),false);
    }

    static Stop assign(int i,Step s,Set<String> eligible,List<String> peers) {
        boolean dept=s.source().equals("department");
        var ids=(dept?peers:s.people()).stream().filter(eligible::contains).sorted().toList();
        check(!ids.isEmpty() && ids.size()<=50 && (dept || !s.all() || ids.size()==s.people().size()),
            s.name()+" 审批人不可用、包含本人或人数超限，请联系设计员");
        return new Stop(i,ids);
    }

    static Route resolve(AppDefinition d, Map<String,String> values, Set<String> eligible, List<String> peers) {
        List<Stop> stops=new ArrayList<>();
        for (int i=0;i<d.steps().size();i++) {
            var s=d.steps().get(i);
            if (s.guard()!=null && !s.guard().matches(values)) continue;
            stops.add(assign(i,s,eligible,peers));
        }
        check(!stops.isEmpty(),"审批路径不能为空");
        return new Route(stops);
    }
}
