package org.dromara.erp.booking.service.impl;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.booking.domain.BookingTypes.*;
import org.dromara.erp.booking.service.BookingWorkflow;
import org.dromara.erp.booking.service.IBookingService;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.erp.support.DocumentRows;
import org.dromara.erp.support.model.DocumentModel;
import org.dromara.system.api.UserGroupService;
import org.dromara.workflow.api.DocumentApproval;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class BookingServiceImpl implements IBookingService {
    private final JdbcTemplate db;
    private final DocumentRequests requests;
    private final BookingCalendar calendar;
    private final UserGroupService groups;
    private final ObjectProvider<DocumentApproval> approvals;

    private static final Map<Integer,DocumentModel> MODELS = DocumentModel.releases("booking");
    private static final Map<String,Class<?>> INPUTS = Map.of("save",BookingSave.class,"decision",Decision.class,
        "release",Cancellation.class);

    static {
        for (var model : MODELS.values()) {
            model.verifyInput("booking",BookingSave.class,"version","rooms");
            model.verifyInput("bookingLine",RoomInput.class,"id");
            for (var key : model.rowActions()) model.transition(key);
        }
    }

    private boolean reviewer(Actor user) {
        return (user.can("approve") || user.can("reject")) && groups.activeMemberIds("BOOKING_REVIEWER").contains(user.id());
    }

    private DocumentRows<BookingVo> rows(Actor user, boolean history) {
        boolean reviewer = reviewer(user);
        return new DocumentRows<>(db, MODELS.get(1).root(), "applicantId", user.id(),
            reviewer || user.can("audit"), (rs, i) -> {
                long id = rs.getLong("id"), owner = rs.getLong("applicantId");
                int release = rs.getInt("definition_version");
                String status = rs.getString("status");
                var model = DocumentModel.require(MODELS, release);
                List<String> allowed = history ? List.of() : BookingWorkflow.policy(approvals)
                    .reviewActions(model, release, id, status, user.id(), owner, reviewer, user::can, Set.of("release"));
                return new BookingVo(id, owner, rs.getString("purpose"), rs.getDate("meetingDate").toLocalDate(),
                    status, rs.getInt("version"), release, allowed);
            });
    }

    public PageResult<BookingVo> list(Actor user, int page, int size) {
        if (!user.can("list")) throw new ServiceException("查询无效");
        return rows(user, false).page(page, size);
    }

    public BookingDetail detail(Actor user,long id) {
        if (!user.can("query")) throw new ServiceException("无查看权限");
        return new BookingDetail(rows(user, false).load(id, false),calendar.lines(id));
    }

    public BookingDetail task(Actor user,long taskId,boolean history) {
        var ticket = BookingWorkflow.policy(approvals).resolve(taskId, history, user.id(), user::can);
        var doc = rows(user, history).load(ticket.documentId(), false);
        ticket.check(doc.definitionVersion(), BookingWorkflow.active(doc.status()), doc.allowedActions());
        return new BookingDetail(doc,calendar.lines(doc.id()));
    }

    public List<RoomOption> catalog() { return calendar.catalog(); }

    public List<Long> reviewers(Actor user, long id) {
        if (!user.can("history")) throw new ServiceException("无历史权限");
        var doc = rows(user, true).load(id, false);
        return BookingWorkflow.policy(approvals).reviewers(doc.definitionVersion(), id, doc.applicantId(),
            doc.status(), () -> groups.activeMemberIds("BOOKING_REVIEWER"));
    }

    public List<BookingEvent> history(Actor user,long id) {
        if (!user.can("history")) throw new ServiceException("无历史权限");
        rows(user, true).load(id, false);
        return db.query("""
            SELECT version,action_code,to_status,operator_name,opinion,create_time FROM erp_document_history
            WHERE document_type='booking' AND document_id=? ORDER BY version
            """,(rs,i) -> new BookingEvent(rs.getInt(1),rs.getString(2),rs.getString(3),
                rs.getString(4),rs.getString(5),rs.getString(6)),id);
    }

    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public BookingResult execute(Actor user,String key,Long id,String action,Command body) {
        DocumentRequests.checkCommand(user.can(action), action, id, body.version());
        var result=requests.execute(user.id(),"booking."+action,key,Arrays.asList(id,body),()->apply(user,id,action,body));
        return new BookingResult(result.id(),result.version(),result.status());
    }

    private DocumentRequests.Receipt apply(Actor user,Long target,String action,Command body) {
        var old=target==null?null:rows(user, false).load(target, true);
        if (old != null) DocumentRequests.checkUpdate(old.version(), body.version(), old.allowedActions(), action);
        int release = requests.definitionVersion("booking", old == null ? null : old.definitionVersion());
        var step=DocumentModel.require(MODELS, release).transition(action);
        if (!INPUTS.get(step.input()).isInstance(body)) throw new ServiceException("动作参数不匹配");
        String from=old==null?null:old.status(), next=step.next(from);
        long id=target==null?IdWorker.getId():target;
        int version=old==null?1:old.version()+1;
        var lines=old==null?List.<RoomLine>of():calendar.lines(id);
        String note=body instanceof Decision d?d.note():body instanceof Cancellation c?c.note():null;
        if ((step.nonBlank().contains("note") && (note==null || note.isBlank())) || (note!=null && note.length()>200))
            throw new ServiceException("请填写有效的办理意见");
        if (body instanceof Decision) {
            if (action.equals("submit")) calendar.validate(old,lines);
            BookingWorkflow.policy(approvals).progress(release, id, Long.toString(id), user.id(), action, note,
                old.applicantId(), () -> requests.reviewers("booking", id, groups.activeMemberIds("BOOKING_REVIEWER")));
            if (action.equals("approve")) calendar.reserve(old,lines);
        }
        if (body instanceof Cancellation) calendar.cancel(old,lines);
        var purpose=body instanceof BookingSave save?save.purpose().strip():old.purpose();
        var date=body instanceof BookingSave save?save.meetingDate():old.meetingDate();
        if (purpose.isBlank() || purpose.length()>200 || date==null) throw new ServiceException("请核对会议主题和日期");
        if (old==null) {
            db.update("INSERT INTO erp_booking(id,applicant_id,purpose,meeting_date,status,version,definition_version) VALUES(?,?,?,?,?,?,?)",
                id,user.id(),purpose,date,next,version,release);
        } else if (db.update("UPDATE erp_booking SET purpose=?,meeting_date=?,status=?,version=? WHERE id=? AND version=? AND status=?",
            purpose,date,next,version,id,old.version(),from)!=1) throw new ServiceException("版本冲突");
        if (body instanceof BookingSave save) calendar.replace(id,save,lines);
        return requests.finish("booking", new DocumentRequests.Receipt(id, Long.toString(id), version, next),
            action, from, user.id(), user.name(), note,
            old==null?Map.of():snapshot(from,old.purpose(),old.meetingDate(),lines),
            snapshot(next,purpose,date,calendar.lines(id)));
    }

    private Map<String,String> snapshot(String status,String purpose,java.time.LocalDate date,List<RoomLine> lines) {
        var values=new TreeMap<String,String>();
        values.put("status",status);
        values.put("meetingDate",date.toString());
        values.put("purpose",purpose);
        for (var line:lines) {
            String prefix="rooms."+line.id()+".";
            values.put(prefix+"roomCode",line.roomCode());
            values.put(prefix+"roomName",line.roomName());
            values.put(prefix+"startHour",Integer.toString(line.startHour()));
            values.put(prefix+"endHour",Integer.toString(line.endHour()));
        }
        return values;
    }
}
