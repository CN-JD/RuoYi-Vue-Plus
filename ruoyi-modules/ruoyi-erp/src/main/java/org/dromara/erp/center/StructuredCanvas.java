package org.dromara.erp.center;

import java.util.*;
import org.dromara.erp.center.FlowCanvas.*;
import org.dromara.erp.center.ReviewPlan.Step;
import org.dromara.workflow.api.DocumentApproval.*;
import static org.dromara.erp.center.AppDefinition.check;

/** A split owns its join. Both sides of a choice are checked even when only one can run. */
public final class StructuredCanvas {
    final List<Entry> entries=new ArrayList<>();
    private final FlowCanvas canvas;
    private final Map<String,Node> byId=new LinkedHashMap<>();
    private final Map<String,List<Node>> out=new HashMap<>();
    private final Set<String> visited=new HashSet<>();
    private final Map<String,List<Integer>> indices=new HashMap<>();
    private final Map<String,Integer> joinCounts=new HashMap<>();
    private final List<Block> root;

    private record Block(Node node,List<Integer> steps,List<List<Block>> branches,int quorum) {
        boolean unconditional() {
            if(node.kind().equals("choice")) return branches.stream().allMatch(StructuredCanvas::guaranteed);
            if(!node.rules().isEmpty()) return false;
            return !steps.isEmpty() || branches.stream().anyMatch(StructuredCanvas::guaranteed);
        }
    }
    private record Chain(List<Block> blocks,Node exit) {}

    StructuredCanvas(FlowCanvas canvas) {
        this.canvas=canvas;
        check(canvas.nodes()!=null && canvas.nodes().size()<=64 && canvas.links()!=null && canvas.links().size()<=96,"画布超过节点或连线上限");
        for(var n:canvas.nodes()) {
            check(n!=null && n.id()!=null && n.id().matches("[a-zA-Z0-9_-]{1,40}") && byId.put(n.id(),n)==null
                && n.kind()!=null && n.rules()!=null && n.x()>=0 && n.x()<=4000 && n.y()>=0 && n.y()<=6000,"画布节点无效或重复");
        }
        var seen=new HashSet<Link>();
        for(var link:canvas.links()) {
            check(link!=null && seen.add(link) && byId.containsKey(link.from()) && byId.containsKey(link.to()),"无效或重复连线");
            out.computeIfAbsent(link.from(),key->new ArrayList<>()).add(byId.get(link.to()));
        }
        var start=byId.get("start");
        check(start!=null && start.kind().equals("start") && start.rules().isEmpty(),"缺少提交节点");
        visited.add("start");
        var chain=parse(next(start),0);
        var end=chain.exit;
        check(end.id().equals("end") && end.kind().equals("end") && end.rules().isEmpty() && !out.containsKey("end")
            && visited.size()+1==byId.size(),"存在孤立节点、未配对汇聚或错误终点");
        root=chain.blocks;
        check(entries.size()<=48 && guaranteed(root),"最多 48 级审批，每条可能路径至少要有一项必经审批");
    }

    private static boolean guaranteed(List<Block> blocks) { return blocks.stream().anyMatch(Block::unconditional); }
    private Node next(Node n) {
        var list=out.get(n.id());
        check(list!=null && list.size()==1,n.name()+" 请连接一个后继节点");
        return list.getFirst();
    }
    private Chain parse(Node n,int depth) {
        check(depth<=6,"条件和并行最多嵌套六层");
        var blocks=new ArrayList<Block>();
        while(!Set.of("end","join","merge").contains(n.kind())) {
            check(visited.add(n.id()),"存在回路或分支交叉，请使用独立汇聚节点");
            boolean choice=n.kind().equals("choice");
            if(choice || n.kind().equals("fork")) {
                var targets=out.get(n.id());
                check(targets!=null && targets.size()>=2 && targets.size()<=(choice?2:6),
                    choice?"条件分支需要符合和否则两条连线":"并行分发需要 2 至 6 条分支");
                check(!choice || !n.rules().isEmpty(),"请配置条件分支的判断规则");
                List<List<Block>> branches=new ArrayList<>();
                Node join=null;
                for(var target:targets) {
                    var branch=parse(target,depth+1);
                    check(branch.exit.kind().equals(choice?"merge":"join") && (join==null || branch.exit==join),
                        choice?"条件两路须接入同一个条件合并":"并行分支须进入同一个并行汇聚，内层先汇聚");
                    check(choice || !branch.blocks.isEmpty(),"并行分支不可为空");
                    join=branch.exit;
                    branches.add(branch.blocks);
                }
                check(visited.add(join.id()) && join.rules().isEmpty(),"汇聚节点不可重复使用或设置条件");
                int count=choice || join.quorum()==null?0:join.quorum();
                check(count>=0 && count<=targets.size(),"汇聚数量不能超过分支数");
                joinCounts.put(join.id(),count);
                blocks.add(new Block(n,List.of(),branches,count));
                n=next(join);
            } else {
                boolean ladder=n.kind().equals("ladder");
                check(ladder || n.kind().equals("review"),"无效节点类型");
                int size=ladder?n.depth():1;
                check(size>=1 && size<=6,"组织审批层数无效");
                List<Integer> steps=new ArrayList<>();
                for(int i=1;i<=size;i++) {
                    var step=ladder?new Step(n.name()+" · "+i+"级",false,"leader",List.of(),null):
                        new Step(n.name(),n.all(),n.source(),n.people(),null);
                    steps.add(entries.size());
                    entries.add(new Entry(step,entries.size(),ladder?i:0,List.of()));
                }
                indices.put(n.id(),steps);
                blocks.add(new Block(n,steps,List.of(),0));
                n=next(n);
            }
        }
        return new Chain(blocks,n);
    }

    /** Persistent remaining work: leaf, ordered sequence (need=0), or counted branches. */
    public record Path(Integer leaf,int need,List<Path> parts) {
        boolean empty() { return leaf==null && parts.isEmpty(); }
        boolean contains(int i) { return leaf!=null?leaf==i:parts.stream().anyMatch(p->p.contains(i)); }
        void active(Set<Integer> result) {
            if(leaf!=null) result.add(leaf);
            else if(need>0) parts.forEach(p->p.active(result));
            else if(!parts.isEmpty()) parts.getFirst().active(result);
        }
        Path finish(int i) {
            if(!contains(i)) return this;
            if(leaf!=null) return new Path(null,0,List.of());
            var rest=parts.stream().map(p->p.finish(i)).filter(p->!p.empty()).toList();
            int remaining=need==0?0:need-(parts.size()-rest.size());
            return new Path(null,remaining,need>0 && remaining==0?List.of():rest);
        }
    }

    Path resolve(Map<String,String> values,List<String> trace) { return sequence(root,values,trace); }
    private Path sequence(List<Block> blocks,Map<String,String> values,List<String> trace) {
        List<Path> result=new ArrayList<>();
        for(var b:blocks) {
            var rules=b.node.rules();
            boolean match=FlowCanvas.matches(rules,values);
            if(b.node.kind().equals("choice")) {
                trace.add(b.node.name()+" · "+(match?"符合":"否则"));
                result.addAll(sequence(b.branches.get(match?0:1),values,trace).parts);
            } else if(match && !b.steps.isEmpty()) {
                for(int i:b.steps) result.add(new Path(i,0,List.of()));
            } else if(match) {
                var branches=b.branches.stream().map(chain->sequence(chain,values,trace)).filter(p->!p.empty()).toList();
                trace.add("并行 · 命中 "+branches.size()+" 路，"+(b.quorum==0?"全部完成":("完成 "+b.quorum+" 路"))+"后汇聚");
                check(b.quorum<=branches.size(),"命中分支少于汇聚要求，请联系设计员");
                if(!branches.isEmpty()) result.add(new Path(null,b.quorum==0?branches.size():b.quorum,branches));
            }
        }
        return new Path(null,0,result);
    }

    Graph graph(AppDefinition d) {
        var vertices=new ArrayList<Vertex>();
        var arcs=new ArrayList<Arc>();
        var first=new HashMap<String,String>();
        var last=new HashMap<String,String>();
        int i=0;
        for(var n:canvas.nodes()) {
            var steps=indices.get(n.id());
            String code="gate"+i++;
            int x=n.x()+100,y=n.y()*2+160;
            if(steps!=null) {
                for(int j:steps) {
                    var step=entries.get(j).step();
                    code="step"+j;
                    vertices.add(new Vertex(code,1,step.name(),x,y,step.all()));
                    if(first.putIfAbsent(n.id(),code)!=null) arcs.add(new Arc(last.get(n.id()),code,null));
                    last.put(n.id(),code);
                    y+=90;
                }
                continue;
            }
            int type=switch(n.kind()) {case "start"->1;case "end"->2;case "choice","merge"->3;default->4;};
            if(type==1) code="apply";
            if(type==2) code="end";
            int count=joinCounts.getOrDefault(n.id(),0);
            String label=switch(n.kind()) {
                case "join" -> count==0?"全部汇聚":"完成 "+count+" 路汇聚";
                case "choice" -> "条件判断 · "+n.rules().size()+"组";
                case "start" -> "申请人";
                case "end" -> "结束";
                case "merge" -> "条件合并";
                default -> "并行分发";
            };
            vertices.add(new Vertex(code,type,label,x,y,false));
            first.put(n.id(),code);
            last.put(n.id(),code);
        }
        for(var e:canvas.links()) {
            var n=byId.get(e.from());
            String label=n.kind().equals("choice")?(out.get(n.id()).getFirst().id().equals(e.to())?"符合":"否则"):null;
            arcs.add(new Arc(last.get(e.from()),first.get(e.to()),label));
        }
        return new Graph(entries.stream().map(e->new Level(e.step().name(),e.step().all(),null,e.group())).toList(),
            d.allowReturn(),true,new Diagram(vertices,arcs));
    }
}
