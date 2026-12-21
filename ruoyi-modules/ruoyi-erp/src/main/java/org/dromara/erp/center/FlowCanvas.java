package org.dromara.erp.center;

import java.util.*;
import org.dromara.erp.center.ReviewPlan.*;
import org.dromara.workflow.api.DocumentApproval.*;
import org.dromara.system.api.ApproverDirectory;
import static org.dromara.erp.center.AppDefinition.*;

/** Compile connected stages. Parallel branches are independent tasks sharing one explicit join. */
public record FlowCanvas(List<Node> nodes, List<Link> links, Integer format) {
    public FlowCanvas(List<Node> nodes,List<Link> links) { this(nodes,links,null); }
    boolean structured() { return Integer.valueOf(2).equals(format); }
    public record Node(String id,String kind,int x,int y,String name,boolean all,String source,
                       List<String> people,int depth,List<List<Guard>> rules,Integer quorum) {
        public Node(String id,String kind,int x,int y,String name,boolean all,String source,
                    List<String> people,int depth,List<List<Guard>> rules) {
            this(id,kind,x,y,name,all,source,people,depth,rules,null);
        }
    }
    public record Link(String from,String to) {}
    record Entry(Step step,int group,int rank,List<List<Guard>> rules) {}

    static boolean matches(List<List<Guard>> rules,Map<String,String> values) {
        return rules.isEmpty() || rules.stream().anyMatch(group->group.stream().allMatch(g->g.matches(values)));
    }

    private static Node only(List<Node> nodes) {
        check(nodes!=null && nodes.size()==1,"请从每个普通节点连出一条线，只有并行分发能连出多条线");
        return nodes.getFirst();
    }

    List<Entry> compile() {
        if(structured()) return new StructuredCanvas(this).entries;
        check(nodes!=null && nodes.size()<=32 && links!=null && links.size()<=48,"画布节点或连线超限");
        Map<String,Node> index=new HashMap<>();
        Map<Node,List<Node>> out=new HashMap<>();
        for(Node n:nodes) {
            check(n!=null && n.id!=null && n.id.matches("[a-zA-Z0-9_-]{1,40}") && index.put(n.id,n)==null
                && n.kind!=null && n.rules!=null && n.x>=0 && n.y>=0 && n.x<=1800 && n.y<=1800,"节点无效或重复");
        }
        for(Link e:links) {
            check(e!=null && index.containsKey(e.from) && index.containsKey(e.to),"连线必须连接已有节点");
            out.computeIfAbsent(index.get(e.from),k->new ArrayList<>()).add(index.get(e.to));
        }
        Node cursor=index.get("start");
        check(cursor!=null && cursor.kind.equals("start") && cursor.rules.isEmpty(),"缺少开始节点");
        Set<String> seen=new HashSet<>();
        seen.add("start");
        List<Entry> entries=new ArrayList<>();
        while(true) {
            Node n=only(out.get(cursor));
            check(seen.add(n.id),"流程存在回路或重复连线");
            if(n.kind.equals("end")) {
                check("end".equals(n.id) && !out.containsKey(n) && n.rules.isEmpty() && seen.size()==nodes.size(),"存在孤立节点或错误终点");
                break;
            }
            int group=entries.size();
            cursor=n;
            switch(n.kind) {
                case "fork" -> {
                    var branches=out.get(n);
                    check(branches!=null && branches.size()>=2 && branches.size()<=6,"并行分发需连接 2 至 6 个审批节点");
                    Node join=null;
                    for(Node b:branches) {
                        check(seen.add(b.id) && b.kind.equals("review") && b.rules.isEmpty(),"每个并行分支需连接独立审批节点，条件配置在分发节点");
                        var end=only(out.get(b));
                        check(end.kind.equals("join") && end.rules.isEmpty() && (join==null || end==join),"并行分支必须连到同一个汇聚节点");
                        join=end;
                        entries.add(new Entry(new Step(b.name,b.all,b.source,b.people,null),group,0,n.rules));
                    }
                    check(seen.add(join.id),"汇聚节点重复");
                    cursor=join;
                }
                case "ladder" -> {
                    check(n.depth>=1 && n.depth<=6,"组织审批需设置 1 至 6 级");
                    for(int i=1;i<=n.depth;i++)
                        entries.add(new Entry(new Step(n.name+" · "+i+"级",false,"leader",List.of(),null),entries.size(),i,n.rules));
                }
                case "review" -> entries.add(new Entry(new Step(n.name,n.all,n.source,n.people,null),group,0,n.rules));
                default -> check(false,"请检查分发和汇聚的连接顺序");
            }
        }
        check(!entries.isEmpty() && entries.size()<=24,"请配置 1 至 24 个实际审批节点");
        return entries;
    }

    void validate(AppDefinition d,Set<String> eligible) {
        var entries=compile();
        if(structured()) {
            for(Node n:nodes) validateRules(d,n.rules,n.name);
        } else check(entries.stream().anyMatch(e->e.rules.isEmpty()),"至少需要一组无条件审批");
        Set<String> names=new HashSet<>();
        for(Node n:nodes) if(n.kind.equals("ladder")) label(n.name,24);
        for(Entry e:entries) {
            var s=e.step;
            label(s.name(),32);
            check(names.add(s.name().strip()),"审批节点名称重复");
            if(e.rank==0) ReviewPlan.validatePeople(s,eligible);
            if(!structured()) validateRules(d,e.rules,s.name());
        }
    }

    private void validateRules(AppDefinition d,List<List<Guard>> rules,String name) {
            check(rules.size()<=6,"最多六组条件");
            for(var group:rules) {
                check(group!=null && !group.isEmpty() && group.size()<=6,"每组需要 1 至 6 条条件");
                for(var g:group) {
                    check(g!=null,"无效条件");
                    ReviewPlan.validateGuard(d,g,name);
                }
            }
    }

    Graph graph(AppDefinition d) {
        if(structured()) return new StructuredCanvas(this).graph(d);
        return new Graph(compile().stream().map(e->{
            String desc=null;
            if(!e.rules.isEmpty()) {
                var fields=new HashMap<String,String>();
                d.fields().forEach(f->fields.put(f.key(),f.label()));
                desc=String.join(" 或 ",e.rules.stream().map(group->String.join(" 且 ",group.stream()
                    .map(g->fields.get(g.field())+g.op()+g.value()).toList())).toList());
                if(desc.length()>88) desc="组合条件（"+e.rules.size()+" 组，详见应用设计）";
            }
            return new Level(e.step.name(),e.step.all(),desc,e.group);
        }).toList(),d.allowReturn(),true);
    }

    Route resolve(AppDefinition d,Map<String,String> values,Set<String> eligible,ApproverDirectory directory,long actor,int revision,List<String> trace) {
        var program=structured()?new StructuredCanvas(this):null;
        var entries=program==null?compile():program.entries;
        var path=program==null?null:program.resolve(values,trace);
        int depth=entries.stream().mapToInt(Entry::rank).max().orElse(0);
        var leaders=depth==0?List.<String>of():directory.leaders(actor,depth);
        var peers=entries.stream().anyMatch(e->"department".equals(e.step.source()))?directory.departmentPeers(actor):List.<String>of();
        List<Stop> stops=new ArrayList<>();
        for(int i=0;i<entries.size();i++) {
            if(path!=null && !path.contains(i)) continue;
            Entry e=entries.get(i);
            if(!matches(e.rules,values)) continue;
            if(e.rank>0) {
                check(leaders.size()>=e.rank && eligible.contains(leaders.get(e.rank-1)),e.step.name()+" 缺少有效负责人、负责人是本人或没有审批权限");
                stops.add(new Stop(i,List.of(leaders.get(e.rank-1))));
            } else stops.add(ReviewPlan.assign(i,e.step,eligible,peers));
        }
        check(!stops.isEmpty(),"审批路径不能为空");
        return path==null?new Route(stops):Route.build(stops,path,revision,List.of());
    }

    Route resolve(AppDefinition d,Map<String,String> values,Set<String> eligible,ApproverDirectory directory,long actor) {
        return resolve(d,values,eligible,directory,actor,1,new ArrayList<>());
    }
}
