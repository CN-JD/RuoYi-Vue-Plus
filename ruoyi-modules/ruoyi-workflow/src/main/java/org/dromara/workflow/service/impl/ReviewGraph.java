package org.dromara.workflow.service.impl;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import java.util.*;
import org.dromara.workflow.api.DocumentApproval.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** Only server-generated binary decisions enter the engine expression language. */
final class ReviewGraph {
    private record Node(String code, int type, String label, String permission, String ratio, String point) {}
    private record Edge(String from, int source, String to, int target, String kind, String condition, String label) {}
    private final List<Node> nodes=new ArrayList<>();
    private final List<Edge> edges=new ArrayList<>();

    ReviewGraph(Graph graph) {
        nodes.add(new Node("start",0,"开始",null,"0","300,60"));
        if(graph.diagram()!=null) { structured(graph); return; }
        nodes.add(new Node("apply",1,"申请人","${initiator}","0","300,170"));
        edges.add(new Edge("start",0,"apply",1,"PASS",null,null));
        if(graph.canvas()) { canvas(graph); return; }
        int y=170;
        for(int i=0;i<graph.levels().size();i++) {
            var level=graph.levels().get(i);
            boolean guarded=level.condition()!=null;
            int next=i+1;
            boolean end=next==graph.levels().size();
            boolean gateway=!end && graph.levels().get(next).condition()!=null;
            String target=end?"end":(gateway?"gate":"step")+next;
            int type=end?2:gateway?3:1;
            String step="step"+i;
            if(i==0) edges.add(new Edge("apply",1,guarded?"gate0":step,guarded?3:1,"PASS",null,null));
            if(guarded) {
                nodes.add(new Node("gate"+i,3,level.condition(),null,"0","300,"+(y+=130)));
                edges.add(new Edge("gate"+i,3,step,1,"PASS","eq@@take"+i+"|Y","符合"));
                edges.add(new Edge("gate"+i,3,target,type,"PASS","eq@@take"+i+"|N","否则跳过"));
            }
            nodes.add(new Node(step,1,level.name()+(level.all()?" · 会签":" · 或签"),
                "${users"+i+"}",level.all()?"100":"0",(guarded?"600,":"300,")+(y+=130)));
            edges.add(new Edge(step,1,target,type,"PASS",null,null));
            if(graph.allowReturn()) edges.add(new Edge(step,1,"apply",1,"REJECT",null,"退回"));
        }
        nodes.add(new Node("end",2,"结束",null,"0","300,"+(y+120)));
    }

    private void structured(Graph graph) {
        Map<String,Integer> types=new HashMap<>();
        for(var vertex:graph.diagram().nodes()) {
            String code=vertex.code();
            String permission=code.equals("apply")?"${initiator}":vertex.type()==1?"${users"+code.substring(4)+"}":null;
            nodes.add(new Node(code,vertex.type(),vertex.name(),permission,vertex.all()?"100":"0",
                vertex.x()+","+vertex.y()));
            types.put(code,vertex.type());
            if(vertex.type()==1 && !code.equals("apply") && graph.allowReturn())
                edges.add(new Edge(code,1,"apply",1,"REJECT",null,"退回"));
        }
        pass("start",0,"apply",1);
        for(var arc:graph.diagram().links()) {
            edges.add(new Edge(arc.from(),types.get(arc.from()),arc.to(),types.get(arc.to()),"PASS",null,arc.label()));
        }
    }

    private void pass(String from,int source,String to,int target) {
        edges.add(new Edge(from,source,to,target,"PASS",null,null));
    }

    private void canvas(Graph graph) {
        var levels=graph.levels();
        String previous="apply";
        int type=1,y=170;
        for(int i=0;i<levels.size();) {
            int end=i+1;
            while(end<levels.size() && levels.get(end).group()==i) end++;
            boolean parallel=end>i+1;
            String entry=(parallel?"fork":"step")+i;
            int kind=parallel?4:1;
            var condition=levels.get(i).condition();
            if(condition!=null) {
                String gate="gate"+i;
                nodes.add(new Node(gate,3,condition,null,"0","300,"+(y+=140)));
                pass(previous,type,gate,3);
                boolean finish=end==levels.size();
                int target=finish?2:levels.get(end).condition()!=null?3:
                    end+1<levels.size() && levels.get(end+1).group()==end?4:1;
                String skip=finish?"end":(target==3?"gate":target==4?"fork":"step")+end;
                edges.add(new Edge(gate,3,entry,kind,"PASS","eq@@take"+i+"|Y","符合"));
                edges.add(new Edge(gate,3,skip,target,"PASS","eq@@take"+i+"|N","否则"));
            } else pass(previous,type,entry,kind);
            if(parallel) nodes.add(new Node(entry,4,"并行分发",null,"0","300,"+(y+=140)));
            y+=140;
            for(int j=i;j<end;j++) {
                var l=levels.get(j);
                String step="step"+j;
                nodes.add(new Node(step,1,l.name()+(l.all()?" · 会签":" · 或签"),
                    "${users"+j+"}",l.all()?"100":"0",(parallel?120+(j-i)*260:300)+","+y));
                if(parallel) {
                    pass(entry,4,step,1);
                    pass(step,1,"join"+i,4);
                }
                if(graph.allowReturn()) edges.add(new Edge(step,1,"apply",1,"REJECT",null,"退回"));
            }
            previous=parallel?"join"+i:entry;
            type=kind;
            if(parallel) nodes.add(new Node(previous,4,"全部汇聚",null,"0","300,"+(y+=140)));
            i=end;
        }
        pass(previous,type,"end",2);
        nodes.add(new Node("end",2,"结束",null,"0","300,"+(y+140)));
    }

    void install(JdbcTemplate db,Binding b) {
        for(var n:nodes) db.update("""
            INSERT INTO flow_node(id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate)
            VALUES(?,?,?,?,?,?,?,?,?)
            """,IdWorker.getId(),b.definitionId(),n.type,n.code,n.label,n.permission,n.ratio,b.path(),n.point);
        for(var e:edges) db.update("""
            INSERT INTO flow_skip(id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type,skip_condition,skip_name)
            VALUES(?,?,?,?,?,?,?,?,?)
            """,IdWorker.getId(),b.definitionId(),e.from,e.source,e.to,e.target,e.kind,e.condition,e.label);
    }

    boolean matches(JdbcTemplate db,Binding b) {
        var actual=db.query("""
            SELECT node_code,node_type,node_name,permission_flag,node_ratio,coordinate FROM flow_node
            WHERE definition_id=? AND del_flag='0' AND form_path=? AND node_config IS NULL AND listener_path IS NULL
            AND event_type IS NULL AND ext IS NULL
            """,(r,i)->new Node(r.getString(1),r.getInt(2),r.getString(3),r.getString(4),r.getString(5),r.getString(6)),
            b.definitionId(),b.path());
        var links=db.query("""
            SELECT now_node_code,now_node_type,next_node_code,next_node_type,skip_type,skip_condition,skip_name
            FROM flow_skip WHERE definition_id=? AND del_flag='0'
            """,(r,i)->new Edge(r.getString(1),r.getInt(2),r.getString(3),r.getInt(4),r.getString(5),r.getString(6),r.getString(7)),
            b.definitionId());
        return actual.size()==nodes.size() && actual.containsAll(nodes) && links.size()==edges.size() && links.containsAll(edges);
    }
}
