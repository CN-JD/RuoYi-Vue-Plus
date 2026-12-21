package org.dromara.erp.center;

import java.util.*;
import lombok.RequiredArgsConstructor;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import org.dromara.common.satoken.utils.LoginHelper;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.workflow.api.DocumentApproval;
import org.dromara.workflow.api.DocumentApproval.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.dromara.system.api.ApproverDirectory.Person;
import org.springframework.transaction.annotation.Transactional;
import static org.dromara.erp.center.AppDefinition.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly=true)
public class RequestService {
    private final org.dromara.system.api.ApproverDirectory directory;
    private final ApplicationService apps;
    private final NativeApplications extensions;
    private final ApprovalUpdates updates;
    private final JdbcTemplate db;
    private final PurchaseBudget budgets;
    private final List<RequestEffect> effects;
    private final DocumentRequests intents;
    private final ObjectProvider<DocumentApproval> engine;

    public record Form(String code,int version,Long id,int revision,Map<String,Object> values,String opinion) {}
    private record Plan(ReviewPlan.Route route,Set<Long> handlers) {}

    private Plan plan(AppDefinition config,Map<String,String> normalized,List<Person> people,long actor,
                      int revision,List<String> trace) {
        Set<String> eligible=new HashSet<>();
        people.forEach(p->eligible.add(p.id()));
        eligible.remove(Long.toString(actor));
        var route=config.canvas()!=null?config.canvas().resolve(config,normalized,eligible,directory,actor,revision,trace):config.steps()==null?null:ReviewPlan.resolve(config,normalized,eligible,directory.departmentPeers(actor));
        var reviewers=route==null?config.reviewers():route.current().pending();
        Set<Long> handlers=new HashSet<>();
        reviewers.stream().filter(eligible::contains).map(Long::valueOf).forEach(handlers::add);
        check(!handlers.isEmpty(),"没有可用的其他审批人，请联系管理员");
        return new Plan(route,handlers);
    }

    public record Sample(AppDefinition definition,String applicant,Map<String,Object> values,List<Integer> completed) {}
    public record Stage(int index,String name,boolean all,List<String> people,String status) {}
    public record Preview(List<String> trace,List<Stage> stages) {}

    public List<Person> applicants() { return directory.eligible("biz:apps:apply"); }

    // Replay whole approvals in memory. Never accept task IDs, persisted state or a caller-supplied route.
    public Preview trial(String code,Sample sample) {
        check(code.matches("app[a-f0-9]{10}") && !apps.app(code,false).builtIn(),"仅常规应用可试跑");
        var d=sample.definition();
        var done=sample.completed();
        check(d!=null && done!=null && done.size()<=48 && done.stream().noneMatch(Objects::isNull),"试跑参数无效");
        check(applicants().stream().anyMatch(p->p.id().equals(sample.applicant())),"请选择有效申请人");
        var people=extensions.people(code);
        var names=new HashMap<String,String>();
        people.forEach(p->names.put(p.id(),p.name()));
        d.validate(null,names.keySet());
        var trace=new ArrayList<String>();
        var plan=plan(d,d.values(sample.values()).conditions(),people,Long.parseLong(sample.applicant()),1,trace);
        var initial=plan.route();
        if(initial==null) {
            check(done.isEmpty() || done.equals(List.of(0)),"试跑步骤无效");
            var users=plan.handlers().stream().map(id->names.get(id.toString())).sorted().toList();
            return new Preview(trace,List.of(new Stage(0,d.stage(),false,users,done.isEmpty()?"当前":"已通过")));
        }
        var graph=ReviewPlan.graph(d);
        var steps=d.planned();
        var route=initial;
        int revision=1;
        for(int index:done) {
            var stop=graph.active(route.stops()).stream().filter(t->t.index()==index).findFirst().orElse(null);
            check(stop!=null,"该节点未激活或已关闭，请重新试跑");
            for(String voter:stop.pending()) {
                var current=route.stops().stream().filter(t->t.index()==index).findFirst().orElseThrow();
                route=route.advance(d,voter,true,current,++revision);
                if(!steps.get(index).all()) break;
            }
        }
        var active=graph.active(route.stops());
        var stages=new ArrayList<Stage>();
        for(int i=0;i<steps.size();i++) {
            int index=i;
            var step=steps.get(i);
            var assigned=initial.stops().stream().filter(t->t.index()==index).findFirst().orElse(null);
            var users=assigned==null?List.<String>of():assigned.pending().stream().map(names::get).toList();
            String status=assigned==null?"跳过":done.contains(i)?"已通过":
                active.stream().anyMatch(t->t.index()==index)?"当前":
                route.stops().stream().anyMatch(t->t.index()==index)?"后续":"已取消";
            stages.add(new Stage(i,step.name(),step.all(),users,status));
        }
        return new Preview(trace,stages);
    }

    public record Decision(int revision,String opinion,boolean approve,String node) {}
    public record Row(Long id,String code,String title,int version,int revision,String state,String applicant,String time,boolean mine) {}
    public record Event(String actor,String action,String opinion,String time,String stage,List<String> excluded) {}
    public record Branch(String node,String name,List<String> people) {}
    public record Detail(Row row,AppDefinition config,Map<String,Object> values,List<String> reviewers,List<Event> events,boolean canReview,List<String> path,List<Branch> branches,String node,List<String> closed,String currentStage,boolean budgetBound) {}
    private record RequestData(Row row,long owner,long graph,AppDefinition config,String data,ReviewPlan.Route route,String budgetField) {
        List<Stop> active() {
            return route==null?List.of():ReviewPlan.graph(config).active(route.stops());
        }
        Stop selected(String node) {
            if(route==null || route.stops().isEmpty()) return null;
            if(node==null) return active().stream().filter(s->s.pending().contains(LoginHelper.getUserIdStr()))
                .findFirst().orElse(route.current());
            return active().stream().filter(s->s.node().equals(node)).findFirst().orElse(null);
        }
        Binding binding(Stop stop) {
            var b=ApplicationService.binding(row.code,row.version,graph);
            return stop==null ? b : new Binding(b.type(),b.version(),b.flowCode(),
                graph,b.applicationNode(),stop.node(),b.path());
        }
        String stage(Stop stop) { return stop==null?config.stage():config.planned().get(stop.index()).name(); }
    }
    private static final String QUERY="""
        SELECT d.*,r.definition,r.graph_id,b.amount_field FROM biz_request d
        JOIN biz_release r ON r.code=d.code AND r.version=d.release_version
        LEFT JOIN erp_purchase_release b ON b.code=d.code AND b.version=d.release_version
        """;

    private RequestData map(java.sql.ResultSet rs,int i) throws java.sql.SQLException {
        var config=read(rs.getString("definition"));
        long owner=rs.getLong("applicant_id");
        var row=new Row(rs.getLong("id"),rs.getString("code"),config.title(),rs.getInt("release_version"),
            rs.getInt("revision"),rs.getString("state"),rs.getString("applicant_name"),rs.getString("created_at"),
            owner==LoginHelper.getUserId());
        return new RequestData(row,owner,rs.getLong("graph_id"),config,rs.getString("form_data"),
            rs.getString("route_data")==null?null:JSON.readValue(rs.getString("route_data"),ReviewPlan.Route.class),rs.getString("amount_field"));
    }

    List<Row> list() {
        long user=LoginHelper.getUserId();
        return db.query(QUERY+"""
            WHERE d.applicant_id=? OR EXISTS (
                SELECT 1 FROM biz_request_event e WHERE e.request_id=d.id AND e.actor_id=?)
            OR (? AND EXISTS (
                SELECT 1 FROM erp_approval_instance x JOIN flow_task t ON t.instance_id=x.instance_id
                JOIN flow_user u ON u.associated=t.id AND u.type='1'
                WHERE x.document_type=d.code AND x.document_id=d.id AND u.processed_by=?
                AND u.del_flag='0' AND t.del_flag='0'))
            ORDER BY d.id DESC LIMIT 200
            """,this::map,user,user,directory.eligible("biz:apps:review",user),Long.toString(user))
            .stream().map(RequestData::row).toList();
    }

    private RequestData find(long id,boolean lock) {
        var results=db.query(QUERY+" WHERE d.id=?"+(lock?" FOR UPDATE OF d":""),this::map,id);
        check(!results.isEmpty(),"申请不存在");
        return results.getFirst();
    }

    private boolean reviewer(RequestData data,Stop stop) {
        var row=data.row;
        return !row.mine && row.state.equals("PENDING") && (data.route==null?data.config.reviewers().contains(LoginHelper.getUserIdStr()):stop!=null && stop.pending().contains(LoginHelper.getUserIdStr()))
            && directory.eligible("biz:apps:review", LoginHelper.getUserId())
            && engine.getObject().access(data.binding(stop),row.id,LoginHelper.getUserId())==Access.REVIEW;
    }

    Detail task(long task,boolean history,boolean review) {
        boolean monitor=history && LoginHelper.isSuperAdmin();
        String source=monitor ? "(SELECT id,instance_id FROM flow_his_task UNION ALL SELECT id,instance_id FROM flow_task)"
            : history?"flow_his_task":"flow_task";
        var ids=db.queryForList("""
            SELECT d.id FROM biz_request d JOIN erp_approval_instance x ON x.document_type=d.code AND x.document_id=d.id
            JOIN %s t ON t.instance_id=x.instance_id WHERE t.id=?
            """.formatted(source),Long.class,task);
        check(ids.size()==1,"任务不存在");
        var data=find(ids.getFirst(),false);
        var ticket=engine.getObject().resolve(data.row.code,task,history,LoginHelper.getUserId());
        check(ticket.documentId()==data.row.id && ticket.version()==data.row.version,"任务版本不一致");
        return detail(data.row.id,review && !history,history?null:ticket.node());
    }

    Detail detail(long id,boolean review) {
        return detail(id,review,null);
    }

    private static Map<String,Object> readForm(String snapshot) {
        return JSON.readValue(snapshot,new tools.jackson.core.type.TypeReference<Map<String,Object>>() {});
    }

    // Only return guard outcomes. A previous submission may contain superseded private fields.
    private List<String> excluded(AppDefinition config,String snapshot) {
        if(snapshot==null) return List.of();
        var values=config.values(readForm(snapshot)).conditions();
        if(config.canvas()!=null) return config.canvas().nodes().stream()
            .filter(n->!FlowCanvas.matches(n.rules(),values)).map(FlowCanvas.Node::id).toList();
        if(config.steps()==null) return List.of();
        return config.steps().stream().filter(s->s.guard()!=null && !s.guard().matches(values))
            .map(ReviewPlan.Step::name).toList();
    }

    private Detail detail(long id,boolean review,String node) {
        return readDetail(find(id,false),review,node,null);
    }

    Detail live(long id,int revision,String node,boolean review) {
        return readDetail(find(id,false),review,node,revision);
    }

    private Detail readDetail(RequestData data,boolean review,String node,Integer revision) {
        long id=data.row.id;
        var stop=data.selected(node);
        boolean assigned=reviewer(data,stop);
        if(revision!=null && review && (!assigned || !sameRound(data,revision,stop)))return null;
        boolean visible=LoginHelper.isSuperAdmin() || data.row.mine || assigned || db.queryForObject(
            "SELECT COUNT(*) FROM biz_request_event WHERE request_id=? AND actor_id=?",Integer.class,id,LoginHelper.getUserId())>0;
        if(revision!=null && !visible)return null;
        check(visible,"无权查看此单据");
        var events=db.query("SELECT * FROM biz_request_event WHERE request_id=? ORDER BY revision",
            (rs,i)->new Event(rs.getString("actor_name"),rs.getString("action_code"),rs.getString("opinion"),rs.getString("created_at"),rs.getString("stage_name"),
                excluded(data.config,rs.getString("form_data"))),id);
        var branches=new ArrayList<Branch>();
        if(data.config.canvas()!=null && data.row.state.equals("PENDING")) {
            var people=extensions.people(data.row.code);
            for(var branch:data.active()) {
                var ids=engine.getObject().assignees(data.binding(branch),id);
                var users=people.stream().filter(p->ids.contains(Long.valueOf(p.id()))).map(p->p.name()).toList();
                branches.add(new Branch(branch.node(),data.stage(branch),users));
            }
        }
        List<String> names=List.of();
        if(data.row.state.equals("PENDING") && branches.isEmpty()) {
            var handlers=engine.getObject().assignees(data.binding(stop),id);
            names=extensions.people(data.row.code).stream().filter(p->handlers.contains(Long.valueOf(p.id()))).map(p->p.name()).toList();
        }
        var values=readForm(data.data);
        List<String> path=new ArrayList<>();
        if(data.route==null) path.add(data.config.stage());
        else if(data.route.path()!=null) {
            path.add("当前");
            var steps=data.config.planned();
            for(var item:data.route.stops()) if(item.since()==null) path.add(steps.get(item.index()).name());
        } else {
            var graph=ReviewPlan.graph(data.config);
            Map<Integer,List<String>> groups=new LinkedHashMap<>();
            for(var item:data.route.stops()) {
                var level=graph.levels().get(item.index());
                groups.computeIfAbsent(level.group(),k->new ArrayList<>()).add(level.name()
                    +(graph.canvas()?"":level.all()?" · 会签":" · 或签"));
            }
            for(var group:groups.values()) path.add(String.join(" + ",group));
        }
        return new Detail(data.row,data.config,values,names,events,review && assigned,path,branches,stop==null?null:stop.node(),data.route==null?List.of():data.route.closed(),
            data.row.state.equals("PENDING")?data.stage(stop):null,data.budgetField!=null);
    }

    @Transactional
    public Long submit(Form form,String key) {
        long actor=LoginHelper.getUserId();
        return intents.execute(actor,"apps.submit",key,form,()->{
            check(form.code!=null && form.code.matches("app[a-f0-9]{10}"),"无效应用");
            long id=form.id==null?IdWorker.getId():form.id;
            int revision=form.revision+1;
            if(form.id==null) {
                var app=apps.app(form.code,true);
                check(form.revision==0 && app.active()==form.version && form.version>0,"应用已换版，请重新打开");
            } else {
                var old=find(id,true);
                check(old.row.mine && old.row.code.equals(form.code) && old.row.version==form.version
                    && old.row.revision==form.revision && old.row.state.equals("RETURNED"),"仅可重新提交本人退回的申请");
            }
            var release=apps.version(form.code,form.version);
            var config=release.config();
            var normalized=config.values(form.values);
            for (var effect : effects) effect.validate(form.code, form.version, normalized.form(), actor);
            var data=JSON.writeValueAsString(normalized.form());
            check(form.opinion==null || form.opinion.length()<=200,"说明最多 200 字");
            var plan=plan(config,normalized.conditions(),extensions.people(form.code),actor,revision,new ArrayList<>());
            var route=plan.route();
            var handlers=plan.handlers();
            if(form.id==null) {
                db.update("""
                    INSERT INTO biz_request(id,code,release_version,applicant_id,applicant_name,form_data,state,revision)
                    VALUES(?,?,?,?,?,?,'PENDING',1)
                    """,id,form.code,form.version,actor,LoginHelper.getUsername(),data);
            } else db.update("UPDATE biz_request SET state='PENDING',revision=?,form_data=? WHERE id=?",revision,data,id);
            if(route!=null) db.update("UPDATE biz_request SET route_data=? WHERE id=?",route.encode(),id);
            var saved=find(id,false);
            var command=new Request(saved.binding(route==null?null:route.current()),id,Long.toString(id),actor,Operation.SUBMIT,form.opinion,handlers);
            if(route==null) engine.getObject().execute(command);
            else engine.getObject().advance(command,ReviewPlan.graph(config),List.of(),route.stops());
            record(id,revision,"submit",form.opinion,data,null);
            updates.changed(saved.row,revision,"PENDING",actor,actor,Set.of());
            return new DocumentRequests.Receipt(id,Long.toString(id),revision,"PENDING");
        }).id();
    }

    /** Under the request lock, only sibling votes from the very same round may intervene. */
    private boolean sameRound(RequestData data,int revision,Stop stop) {
        if(data.config.canvas()!=null) {
            if(data.route.path()!=null) return stop.since()!=null && revision>=stop.since() && revision<=data.row.revision;
            if(revision==data.row.revision) return true;
            if(revision<1 || revision>data.row.revision) return false;
            var previous=db.queryForList("SELECT stage_name FROM biz_request_event WHERE request_id=? AND revision>? AND action_code='approve'",
                String.class,data.row.id,revision);
            var graph=ReviewPlan.graph(data.config);
            int group=graph.levels().get(stop.index()).group();
            return previous.size()==data.row.revision-revision && previous.stream().allMatch(name->
                graph.levels().stream().anyMatch(level->level.group()==group && level.name().equals(name)));
        }
        if(revision==data.row.revision) return true;
        if(revision<1 || revision>data.row.revision || data.route==null
            || !data.config.steps().get(data.route.current().index()).all()) return false;
        return db.queryForObject("""
            SELECT COUNT(*) FROM biz_request_event
            WHERE request_id=? AND revision>? AND action_code='approve' AND BINARY stage_name=?
            """,Integer.class,data.row.id,revision,data.stage(stop))==data.row.revision-revision;
    }

    @Transactional
    public void decide(long id,Decision cmd) {
        var data=find(id,true);
        var stop=data.selected(cmd.node);
        check(data.config.canvas()==null || cmd.node!=null,"请指定当前审批节点");
        check(reviewer(data,stop) && sameRound(data,cmd.revision,stop),"任务已变化，请刷新待办后重试");
        check(cmd.approve || data.config.allowReturn(),"当前版本不允许退回");
        String note=Objects.toString(cmd.opinion,"").strip();
        check(note.length()<=200 && (!note.isEmpty() || (cmd.approve && !data.config.opinionRequired())),"请填写有效的审批意见");
        var command=new Request(data.binding(stop),id,Long.toString(id),LoginHelper.getUserId(),
            cmd.approve?Operation.ACCEPT:Operation.RETURN,note,Set.of());
        var before=updates.assignments(data.row.code,id);
        String state=cmd.approve?"APPROVED":"RETURNED";
        String route=null;
        if(data.route==null) engine.getObject().execute(command);
        else {
            var next=data.route.advance(data.config,LoginHelper.getUserIdStr(),cmd.approve,stop,data.row.revision+1);
            engine.getObject().advance(command,ReviewPlan.graph(data.config),data.route.stops(),next.stops());
            route=next.encode();
            if(!next.stops().isEmpty()) state="PENDING";
        }
        if ("APPROVED".equals(state)) {
            var values = readForm(data.data);
            if (data.budgetField != null) budgets.reserve(data.row, data.budgetField, values);
            for (var effect : effects) effect.approved(data.row, values);
        }
        db.update("UPDATE biz_request SET state=?,route_data=?,revision=revision+1 WHERE id=?",state,route,id);
        record(id,data.row.revision+1,cmd.approve?"approve":"return",note,null,data.stage(stop));
        updates.changed(data.row,data.row.revision+1,state,LoginHelper.getUserId(),data.owner,before);
    }

    private void record(long id,int revision,String action,String opinion,String data,String stage) {
        db.update("""
            INSERT INTO biz_request_event(request_id,revision,actor_id,actor_name,action_code,opinion,form_data,stage_name)
            VALUES(?,?,?,?,?,?,?,?)
            """,id,revision,LoginHelper.getUserId(),LoginHelper.getUsername(),action,opinion,data,stage);
    }
}
