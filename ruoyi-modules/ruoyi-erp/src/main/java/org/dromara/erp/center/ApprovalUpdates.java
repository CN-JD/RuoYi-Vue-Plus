package org.dromara.erp.center;

import java.util.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.dromara.common.core.enums.PushSourceEnum;
import org.dromara.common.core.enums.PushTypeEnum;
import org.dromara.system.api.MessageService;
import org.dromara.system.api.domain.PushPayloadDTO;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;

/** Only committed transitions can change another user's inbox. */
@Component
@RequiredArgsConstructor
@Slf4j
public class ApprovalUpdates {
    private final JdbcTemplate db;
    private final ApplicationEventPublisher events;
    private final MessageService messages;

    record Assignment(long task,long user) {}
    record Change(long id,int revision,String title,String result,long actor,long owner,
                  Set<Assignment> before,Set<Assignment> after,List<Long> participants) {}

    Set<Assignment> assignments(String code,long id) {
        return new HashSet<>(db.query("""
            SELECT t.id,u.processed_by FROM erp_approval_instance x
            JOIN flow_task t ON t.instance_id=x.instance_id AND t.del_flag='0'
            JOIN flow_user u ON u.associated=t.id AND u.type='1' AND u.del_flag='0'
            WHERE x.document_type=? AND x.document_id=?
            """,(rs,i)->new Assignment(rs.getLong(1),rs.getLong(2)),code,id));
    }

    void changed(RequestService.Row row,int revision,String result,long actor,long owner,Set<Assignment> before) {
        var participants=db.queryForList("SELECT DISTINCT actor_id FROM biz_request_event WHERE request_id=?",Long.class,row.id());
        var after="PENDING".equals(result)?assignments(row.code(),row.id()):Set.<Assignment>of();
        events.publishEvent(new Change(row.id(),revision,row.title(),result,actor,owner,before,after,participants));
    }

    @TransactionalEventListener
    @Transactional(propagation=Propagation.NOT_SUPPORTED)
    public void notifyParticipants(Change change) {
        var added=new HashSet<Long>();
        var removed=new HashSet<Long>();
        var silent=new HashSet<>(change.participants());
        for(var a:change.after()){
            silent.add(a.user());
            if(!change.before().contains(a)) added.add(a.user());
        }
        for(var a:change.before()){
            silent.add(a.user());
            if(!change.after().contains(a) && a.user()!=change.actor()) removed.add(a.user());
        }
        removed.removeAll(added);
        silent.removeAll(added);
        silent.removeAll(removed);
        if(change.actor()!=change.owner()){
            silent.remove(change.owner());
            String status=switch(change.result()){
                case "APPROVED" -> "已批准";
                case "RETURNED" -> "已退回，请修改";
                default -> "审批进度已更新";
            };
            send(change,Set.of(change.owner()),status,"/erp/apps?requestId="+change.id());
        }
        send(change,added,"有新待办","/task/taskWaiting");
        send(change,removed,"原待办已结束","/task/taskWaiting");
        send(change,silent,null,null);
    }

    private void send(Change change,Set<Long> users,String text,String path) {
        var ids=new ArrayList<>(users);
        // sys_message.send_user_ids holds 2000 characters.
        for(int start=0;start<ids.size();start+=80){
            var batch=ids.subList(start,Math.min(start+80,ids.size()));
            var payload=PushPayloadDTO.of(text==null?PushTypeEnum.CUSTOM:PushTypeEnum.MESSAGE,
                PushSourceEnum.WORKFLOW,text==null?"审批更新":change.title()+" · "+text+" · "+change.id(),
                Map.of("requestId",Long.toString(change.id()),"revision",change.revision(),"event","approval.changed"),path);
            try {
                messages.publishMessage(List.copyOf(batch),payload);
            } catch(RuntimeException failure) {
                log.warn("审批消息发送失败，单号 {} 版本 {}",change.id(),change.revision(),failure);
            }
        }
    }
}
