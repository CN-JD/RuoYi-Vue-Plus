package org.dromara.workflow.service.impl;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import java.util.*;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.workflow.api.DocumentApproval.*;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * The application owns the nested join decision. Project its transition into the shared
 * inbox in the same transaction, retaining task IDs on branches which did not move.
 */
final class StructuredTasks {
    private final JdbcTemplate db;
    StructuredTasks(JdbcTemplate db) { this.db=db; }

    void sync(Request cmd,long instance,long task,Graph graph,List<Stop> next) {
        var b=cmd.binding();
        String actor=Long.toString(cmd.actor());
        String owner=db.queryForObject("""
            SELECT create_by FROM flow_instance WHERE id=? AND definition_id=? AND business_id=?
            AND activity_status=1 AND del_flag='0' FOR UPDATE
            """,String.class,instance,b.definitionId(),b.businessKey(cmd.id()));
        boolean back=cmd.operation()==Operation.RETURN;
        boolean submit=cmd.operation()==Operation.SUBMIT;
        if(submit && !actor.equals(owner)) throw new ServiceException("申请人不匹配");
        var live=db.query("SELECT id,node_code FROM flow_task WHERE instance_id=? AND del_flag='0' FOR UPDATE",
            (r,i)->Map.entry(r.getString(2),r.getLong(1)),instance);
        Set<String> kept=new HashSet<>();
        for(var item:live) {
            String code=item.getKey();
            long id=item.getValue();
            boolean current=id==task;
            boolean keep=next.stream().anyMatch(stop->stop.node().equals(code));
            if(keep) kept.add(code);
            if(!current && keep) continue;
            String state=!current?"invalid":back?"back":"pass";
            String note=current?cmd.opinion():back?"申请退回，任务关闭":"汇聚条件已满足，任务关闭";
            int written=db.update("""
                INSERT INTO flow_his_task(id,definition_id,instance_id,task_id,node_code,node_name,node_type,
                    approver,skip_type,flow_status,form_path,message,create_time,update_time)
                SELECT ?,definition_id,instance_id,id,node_code,node_name,node_type,?,?,?,?,?,create_time,NOW()
                FROM flow_task WHERE id=? AND instance_id=? AND del_flag='0'
                """,IdWorker.getId(),current?actor:null,current?(back?"REJECT":"PASS"):"NONE",state,b.path(),note,id,instance);
            if(written!=1) throw new ServiceException("任务已变化");
            if(keep) {
                db.update("UPDATE flow_user SET del_flag='1' WHERE associated=? AND processed_by=? AND type='1'",id,actor);
            } else {
                db.update("UPDATE flow_user SET del_flag='1' WHERE associated=? AND del_flag='0'",id);
                db.update("UPDATE flow_task SET del_flag='1',update_time=NOW(),update_by=? WHERE id=?",actor,id);
            }
        }
        for(var stop:next) {
            if(kept.contains(stop.node())) continue;
            if(stop.pending().isEmpty() || stop.pending().contains(owner)) throw new ServiceException("节点缺少有效审批人");
            add(b,instance,stop.node(),graph.levels().get(stop.index()).name(),stop.pending(),actor);
        }
        if(back) add(b,instance,"apply","申请人",List.of(owner),actor);
        var first=next.isEmpty()?null:next.getFirst();
        db.update("""
            UPDATE flow_instance SET node_code=?,node_name=?,node_type=?,flow_status=?,update_by=?,update_time=NOW()
            WHERE id=? AND definition_id=?
            """,back?"apply":first==null?"end":first.node(),back?"申请人":first==null?"结束":graph.levels().get(first.index()).name(),
            back || first!=null?1:2,back?"back":first==null?"finish":"waiting",actor,instance,b.definitionId());
    }

    private void add(Binding b,long instance,String node,String name,List<String> ids,String actor) {
        long id=IdWorker.getId();
        db.update("""
            INSERT INTO flow_task(id,definition_id,instance_id,node_code,node_name,node_type,flow_status,form_path,create_time,create_by)
            VALUES(?,?,?,?,?,1,'pending',?,NOW(),?)
            """,id,b.definitionId(),instance,node,name,b.path(),actor);
        for(String user:ids) db.update("""
            INSERT INTO flow_user(id,type,processed_by,associated,create_time,create_by) VALUES(?,'1',?,?,NOW(),?)
            """,IdWorker.getId(),user,id,actor);
    }
}
