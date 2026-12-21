package org.dromara.workflow.service.impl;

import lombok.RequiredArgsConstructor;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.common.satoken.utils.LoginHelper;
import org.dromara.workflow.api.DocumentApproval;
import org.dromara.workflow.common.ConditionalOnEnable;
import org.dromara.workflow.domain.bo.*;
import org.dromara.workflow.service.IFlwInstanceService;
import org.dromara.workflow.service.IFlwTaskService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

/** Validate the pinned topology before advancing. Reject ambiguous tasks and unknown outcomes. */
@Service
@ConditionalOnEnable
@RequiredArgsConstructor
public class DocumentApprovalAdapter implements DocumentApproval {
    private final JdbcTemplate db;
    private final IFlwTaskService tasks;
    private final IFlwInstanceService instances;

    private static void require(boolean valid) {
        if (!valid) throw new ServiceException("流程版本、任务状态或办理人不匹配，请刷新或联系管理员");
    }

    private Long instance(Binding b, long id) {
        var links = db.query("""
            SELECT instance_id,definition_id,release_id FROM erp_approval_instance
            WHERE document_type=? AND document_id=?
            """, (rs,i) -> {
            require(rs.getLong(2)==b.definitionId() && rs.getInt(3)==b.version());
            return rs.getLong(1);
        },b.type(),id);
        return links.isEmpty() ? null : links.getFirst();
    }

    private record Task(long id, String node) {}

    private List<Task> pending(Binding b, long instance) {
        return db.query("SELECT id,node_code,definition_id FROM flow_task WHERE instance_id=? AND del_flag='0'",
            (rs,i) -> {
                require(rs.getLong(3)==b.definitionId());
                return new Task(rs.getLong(1),rs.getString(2));
            }, instance);
    }

    private boolean assigned(long task, long actor) {
        return db.queryForObject("""
            SELECT COUNT(*) FROM flow_user WHERE associated=? AND processed_by=? AND type='1' AND del_flag='0'
            """,Integer.class,task,Long.toString(actor)) > 0;
    }

    @Override
    public Access access(Binding b, long id, long actor) {
        var grants = db.query("""
            SELECT i.flow_status, t.node_code, i.create_by,
                   EXISTS (SELECT 1 FROM flow_user u WHERE u.associated=t.id AND u.type='1'
                           AND u.processed_by=? AND u.del_flag='0') AS assigned
            FROM erp_approval_instance x
            LEFT JOIN flow_instance i ON i.id=x.instance_id AND i.definition_id=x.definition_id
              AND i.business_id=? AND i.activity_status=1 AND i.del_flag='0'
            LEFT JOIN flow_task t ON t.instance_id=i.id AND t.definition_id=i.definition_id AND t.del_flag='0'
            WHERE x.document_type=? AND x.document_id=? AND x.definition_id=? AND x.release_id=?
            """, (rs, index) -> {
            String status = rs.getString(1);
            String node = rs.getString(2);
            boolean owner = Long.toString(actor).equals(rs.getString(3));
            boolean assigned = rs.getBoolean(4);
            if (b.applicationNode().equals(node) && ("back".equals(status) || "cancel".equals(status))
                && owner && assigned) return Access.APPLICATION;
            if (b.reviewNode().equals(node) && "waiting".equals(status)) {
                if (owner) return Access.RECALL;
                if (assigned) return Access.REVIEW;
            }
            return Access.BLOCKED;
        }, Long.toString(actor), b.businessKey(id), b.type(), id, b.definitionId(), b.version());
        if (b.flowCode().startsWith("managed_app_") && grants.size()>1 && grants.stream().filter(a->a==Access.REVIEW).count()==1) return Access.REVIEW;
        if (grants.size()==1) return grants.getFirst();
        if (!grants.isEmpty() || instance(b,id)!=null) return Access.BLOCKED;
        return db.queryForObject("SELECT COUNT(*) FROM flow_instance WHERE business_id=?", Integer.class,
            b.businessKey(id)) == 0 ? Access.UNSTARTED : Access.BLOCKED;
    }

    @Override
    public Ticket resolve(String type, long taskId, boolean history, long actor) {
        // The global monitor passes a historical or a still-active task to the same read-only view.
        // A monitor lookup must never convey an approval grant.
        boolean monitor = history && LoginHelper.isSuperAdmin(actor);
        String source = monitor
            ? "(SELECT id,instance_id,definition_id,node_code,del_flag FROM flow_his_task"
                + " UNION ALL SELECT id,instance_id,definition_id,node_code,del_flag FROM flow_task)"
            : history ? "flow_his_task" : "flow_task";
        String scope = monitor ? "" : history ? " AND t.approver=?" :
            " AND EXISTS (SELECT 1 FROM flow_user u WHERE u.associated=t.id AND u.processed_by=? AND u.type='1' AND u.del_flag='0')";
        Object[] args = monitor ? new Object[]{type,taskId} : new Object[]{type,taskId,Long.toString(actor)};
        var rows = db.query("""
            SELECT x.document_id,x.release_id,t.node_code FROM erp_approval_instance x
            JOIN %s t ON t.instance_id=x.instance_id AND t.definition_id=x.definition_id
            WHERE x.document_type=? AND t.id=? AND t.del_flag='0'%s
            """.formatted(source,scope),
            (rs,i) -> new Ticket(rs.getLong(1),rs.getInt(2),rs.getString(3)),args);
        require(rows.size()==1);
        return rows.getFirst();
    }

    @Override
    public List<Long> assignees(Binding binding, long id) {
        Long instance = instance(binding, id);
        if (instance == null) return List.of();
        return db.queryForList("""
            SELECT DISTINCT CAST(u.processed_by AS UNSIGNED)
            FROM flow_task t JOIN flow_user u ON u.associated=t.id AND u.type='1' AND u.del_flag='0'
            JOIN flow_instance i ON i.id=t.instance_id AND i.definition_id=t.definition_id
            WHERE t.instance_id=? AND t.definition_id=? AND t.node_code=? AND t.del_flag='0'
              AND i.business_id=? AND i.activity_status=1 AND i.del_flag='0' AND i.flow_status='waiting'
            """, Long.class, instance, binding.definitionId(), binding.reviewNode(), binding.businessKey(id));
    }

    /** The engine route and definition identifier are never provided by the form designer. */
    private void createDefinition(Binding b,String title) {
        require(b.flowCode().equals("managed_app_" + b.definitionId()) && "/erp/apps".equals(b.path()));
        db.update("""
            INSERT INTO flow_definition(id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
            VALUES(?,?,?,'1762300000000000100',?,1,?,CURRENT_TIMESTAMP)
            """, b.definitionId(),b.flowCode(),title,String.valueOf(b.version()),b.path());
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void deploy(Binding b, String title, Graph graph) {
        createDefinition(b,title);
        var compiled=new ReviewGraph(graph);
        compiled.install(db,b);
        verifyDefinition(b);
        require(compiled.matches(db,b));
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void deploy(Binding b, String title, String reviewLabel) {
        createDefinition(b,title);
        String[] codes = {"start", b.applicationNode(), b.reviewNode(), "end"};
        int[] types = {0,1,1,2};
        String[] labels = {"开始","申请人",reviewLabel,"结束"};
        String[] permissions = {null,"${initiator}","${reviewers}",null};
        for (int i=0;i<4;i++) {
            db.update("""
                INSERT INTO flow_node(id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate)
                VALUES(?,?,?,?,?,?,'0',?,?)
                """, com.baomidou.mybatisplus.core.toolkit.IdWorker.getId(), b.definitionId(),types[i],codes[i],
                labels[i],permissions[i],b.path(),"180,"+(80+120*i));
        }
        for (int[] edge : new int[][]{{0,1},{1,2},{2,3},{2,1}}) {
            int from=edge[0], to=edge[1];
            db.update("""
                INSERT INTO flow_skip(id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type)
                VALUES(?,?,?,?,?,?,?)
                """, com.baomidou.mybatisplus.core.toolkit.IdWorker.getId(),b.definitionId(),codes[from],types[from],
                codes[to],types[to],from<to?"PASS":"REJECT");
        }
        verifyGraph(b);
    }

    private void verifyDefinition(Binding b) {
        var ids = db.queryForList("""
            SELECT id FROM flow_definition WHERE flow_code=? AND is_publish=1 AND activity_status=1 AND del_flag='0'
            AND form_path=? AND def_config IS NULL AND listener_path IS NULL
            """,Long.class,b.flowCode(),b.path());
        require(ids.equals(List.of(b.definitionId())));
    }

    private void verifyGraph(Binding b) {
        verifyDefinition(b);
        var nodes = db.queryForList("""
            SELECT CONCAT(node_code,':',node_type,':',COALESCE(permission_flag,'')) FROM flow_node
            WHERE definition_id=? AND del_flag='0' AND form_path=? AND node_config IS NULL AND listener_path IS NULL
            AND event_type IS NULL AND ext IS NULL AND COALESCE(node_ratio,'0')='0'
            """,String.class,b.definitionId(),b.path());
        String apply=b.applicationNode(), review=b.reviewNode();
        require(nodes.size()==4 && new HashSet<>(nodes).equals(Set.of("start:0:","end:2:",
            apply+":1:${initiator}",review+":1:${reviewers}")));
        var edges = db.queryForList("""
            SELECT CONCAT(now_node_code,':',next_node_code,':',skip_type) FROM flow_skip
            WHERE definition_id=? AND del_flag='0' AND skip_condition IS NULL
            """,String.class,b.definitionId());
        require(edges.size()==4 && new HashSet<>(edges).equals(Set.of("start:"+apply+":PASS",
            apply+":"+review+":PASS", review+":end:PASS",review+":"+apply+":REJECT")));
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY, rollbackFor = Exception.class)
    public void execute(Request cmd) {
        advance(cmd,null,List.of(),List.of());
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY, rollbackFor = Exception.class)
    public void advance(Request cmd, Graph graph, List<Stop> before, List<Stop> after) {
        Binding b = cmd.binding();
        require(LoginHelper.getUserId() == cmd.actor());
        if (graph==null) verifyGraph(b);
        else {
            verifyDefinition(b);
            require(new ReviewGraph(graph).matches(db,b));
            if (cmd.operation()!=Operation.SUBMIT) {
                require(graph.active(before).stream().anyMatch(stop->stop.node().equals(b.reviewNode())
                    && stop.pending().contains(Long.toString(cmd.actor()))));
            }
        }
        Long instance = instance(b,cmd.id());
        String key = b.businessKey(cmd.id());
        if (instance == null && cmd.operation()==Operation.VOID) return;
        if (cmd.operation()==Operation.SUBMIT) {
            if (cmd.candidates().isEmpty()) throw new ServiceException("没有符合条件的审批人");
            require(!cmd.candidates().contains(cmd.actor()));
            String reviewers = cmd.candidates().stream().sorted().map(String::valueOf).collect(Collectors.joining(","));
            var start = new StartProcessBo();
            start.setBusinessId(key);
            start.setFlowCode(b.flowCode());
            start.setHandler(Long.toString(cmd.actor()));
            start.getBizExt().setBusinessCode(cmd.number());
            start.getBizExt().setBusinessTitle(cmd.number());
            start.getVariables().put("reviewers",reviewers);
            if(graph!=null) {
                for(int i=0;i<graph.levels().size();i++) start.getVariables().put("take"+i,"N");
                for(var stop:after) {
                    start.getVariables().put("take"+stop.index(),"Y");
                    start.getVariables().put("users"+stop.index(),String.join(",",stop.pending()));
                }
            }
            var result = tasks.startWorkFlow(start);
            if (instance == null) {
                instance = result.processInstanceId();
                db.update("""
                    INSERT INTO erp_approval_instance(document_type,document_id,release_id,instance_id,definition_id)
                    VALUES(?,?,?,?,?)
                    """,b.type(),cmd.id(),b.version(),instance,b.definitionId());
            }
            require(instance.equals(result.processInstanceId()));
            var task = single(b,instance,b.applicationNode());
            require(task.id()==result.taskId() && assigned(task.id(),cmd.actor()));
            var targets=graph==null ? List.of(new Stop(0,Arrays.asList(reviewers.split(",")))) : graph.active(after);
            Map<String,Object> assignments=new HashMap<>();
            for(var target:targets) assignments.put(graph==null?b.reviewNode():target.node(),String.join(",",target.pending()));
            if(graph!=null && graph.diagram()!=null)
                new StructuredTasks(db).sync(cmd,instance,task.id(),graph,targets);
            else complete(task.id(),cmd,assignments,graph==null?Map.of():start.getVariables());
            if(graph==null) {
                var review=single(b,instance,b.reviewNode());
                checkPeople(review,targets.getFirst());
            } else verifyTasks(b,instance,targets);
        } else {
            require(instance!=null);
            if(graph!=null) verifyTasks(b,instance,graph.active(before));
            var task = graph!=null ? pending(b,instance).stream().filter(t->t.node().equals(b.reviewNode())).findFirst().orElseThrow()
                : single(b,instance,cmd.operation()==Operation.VOID ? b.applicationNode() : b.reviewNode());
            if (cmd.operation()!=Operation.WITHDRAW) require(assigned(task.id(),cmd.actor()));
            if(graph!=null && graph.diagram()!=null) {
                require(cmd.operation()==Operation.ACCEPT || cmd.operation()==Operation.RETURN && graph.allowReturn());
                new StructuredTasks(db).sync(cmd,instance,task.id(),graph,graph.active(after));
            } else switch(cmd.operation()) {
                case ACCEPT -> {
                    Map<String,Object> next=new HashMap<>();
                    if(graph!=null) for(var target:graph.active(after)) {
                        if(graph.active(before).stream().noneMatch(old->old.index()==target.index()))
                            next.put(target.node(),String.join(",",target.pending()));
                    }
                    complete(task.id(),cmd,next,Map.of());
                }
                case RETURN -> {
                    var back = new BackProcessBo();
                    back.setTaskId(task.id());
                    back.setNodeCode(b.applicationNode());
                    back.setMessage(cmd.opinion());
                    require(tasks.backProcess(back));
                }
                case WITHDRAW -> require(instances.cancelProcessApply(new FlowCancelBo(key,cmd.opinion())));
                case VOID -> require(tasks.terminationTask(new FlowTerminationBo(task.id(),cmd.opinion())));
                default -> throw new IllegalStateException();
            }
        }
        String status = db.queryForObject("""
            SELECT flow_status FROM flow_instance WHERE id=? AND definition_id=? AND business_id=? AND del_flag='0'
            """,String.class,instance,b.definitionId(),key);
        switch(cmd.operation()) {
            case SUBMIT -> require("waiting".equals(status));
            case ACCEPT -> {
                if(after.isEmpty()) require("finish".equals(status) && pending(b,instance).isEmpty());
                else {
                    require("waiting".equals(status));
                    verifyTasks(b,instance,graph.active(after));
                }
            }
            case VOID -> require(pending(b,instance).isEmpty());
            case RETURN, WITHDRAW -> {
                require((cmd.operation()==Operation.RETURN ? "back" : "cancel").equals(status));
                single(b,instance,b.applicationNode());
            }
        }
    }

    private void checkPeople(Task task, Stop stop) {
        var remaining=db.queryForList("SELECT processed_by FROM flow_user WHERE associated=? AND type='1' AND del_flag='0'",
            String.class,task.id());
        if(!new HashSet<>(remaining).equals(new HashSet<>(stop.pending())))
            throw new ServiceException("实际审批人与签署规则不一致");
    }

    private void verifyTasks(Binding b,long instance,List<Stop> expected) {
        var live=pending(b,instance);
        if(live.size()!=expected.size()) throw new ServiceException("实际任务数量与审批路径不符");
        for(var stop:expected) {
            var task=live.stream().filter(t->stop.node().equals(t.node())).findFirst()
                .orElseThrow(()->new ServiceException("流程未进入预期节点 "+stop.node()));
            checkPeople(task,stop);
        }
    }

    private Task single(Binding b, long instance, String expected) {
        var tasks = pending(b,instance);
        if(tasks.size()!=1 || !expected.equals(tasks.getFirst().node())) throw new ServiceException("流程未进入预期节点 "+expected);
        return tasks.getFirst();
    }

    private void complete(long task, Request cmd, Map<String,Object> assignees, Map<String,Object> variables) {
        var complete = new CompleteTaskBo();
        complete.getVariables().putAll(variables);
        complete.setHandler(Long.toString(cmd.actor()));
        complete.setTaskId(task);
        complete.setMessage(cmd.opinion());
        complete.setAssigneeMap(assignees);
        require(tasks.completeTask(complete));
    }
}
