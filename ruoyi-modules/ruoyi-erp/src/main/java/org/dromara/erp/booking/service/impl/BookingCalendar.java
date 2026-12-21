package org.dromara.erp.booking.service.impl;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.booking.domain.BookingTypes.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;

@Repository
@RequiredArgsConstructor
@Transactional(propagation = Propagation.MANDATORY)
public class BookingCalendar {
    private final JdbcTemplate db;

    public List<RoomOption> catalog() {
        return db.query("SELECT room_code,room_name FROM erp_room WHERE enabled=1 ORDER BY room_code",
            (rs,i) -> new RoomOption(rs.getString(1),rs.getString(2)));
    }

    public List<RoomLine> lines(long id) {
        return db.query("""
            SELECT id,room_code,room_name,start_hour,end_hour FROM erp_booking_line
            WHERE booking_id=? ORDER BY room_code
            """, (rs,i) -> new RoomLine(rs.getLong(1),rs.getString(2),rs.getString(3),
                rs.getInt(4),rs.getInt(5)), id);
    }

    private String enabledRoom(String code) {
        var names = db.queryForList("""
            SELECT room_name FROM erp_room WHERE room_code=? AND BINARY room_code=BINARY ? AND enabled=1 FOR SHARE
            """, String.class,code,code);
        if (names.size()!=1) throw new ServiceException("会议室不存在或已停用");
        return names.getFirst();
    }

    public void replace(long id, BookingSave data, List<RoomLine> before) {
        var inputs = data.rooms();
        if (inputs == null || inputs.isEmpty() || inputs.size()>8) throw new ServiceException("请选择 1 至 8 间会议室");
        var codes = new TreeSet<String>();
        var keep = new HashSet<Long>();
        for (var input : inputs) {
            if (input==null || input.roomCode()==null || !codes.add(input.roomCode()))
                throw new ServiceException("同一预约单中会议室不能重复");
            if (input.startHour()==null || input.endHour()==null || input.startHour()<8
                || input.endHour()>20 || input.startHour()>=input.endHour())
                throw new ServiceException("使用时段应在 8 至 20 时之间，结束时间须晚于开始时间");
            if (input.id()!=null && (!keep.add(input.id()) || before.stream().noneMatch(line ->
                line.id().equals(input.id()) && line.roomCode().equals(input.roomCode()))))
                throw new ServiceException("会议室明细归属或代码错误");
        }
        for (var line : before) if (!keep.contains(line.id()))
            db.update("DELETE FROM erp_booking_line WHERE booking_id=? AND id=?",id,line.id());
        for (var line : inputs) {
            String name = enabledRoom(line.roomCode());
            if (line.id()==null) {
                db.update("""
                    INSERT INTO erp_booking_line(id,booking_id,room_code,room_name,start_hour,end_hour) VALUES(?,?,?,?,?,?)
                    """,IdWorker.getId(),id,line.roomCode(),name,line.startHour(),line.endHour());
            } else {
                db.update("UPDATE erp_booking_line SET start_hour=?,end_hour=? WHERE booking_id=? AND id=?",
                    line.startHour(),line.endHour(),id,line.id());
            }
        }
        future(data.meetingDate(),lines(id));
    }

    private void future(LocalDate date,List<RoomLine> lines) {
        var now = LocalDateTime.now(ZoneId.of("Asia/Shanghai"));
        if (date==null || lines.isEmpty() || lines.stream().anyMatch(l -> !date.atTime(l.startHour(),0).isAfter(now)))
            throw new ServiceException("预约已开始或使用时间无效");
    }

    public void validate(BookingVo row, List<RoomLine> lines) {
        future(row.meetingDate(),lines);
        for (var line : lines) enabledRoom(line.roomCode());
    }

    // The room/date/hour unique key arbitrates across documents. Always acquire in room/hour order.
    public void reserve(BookingVo row,List<RoomLine> lines) {
        validate(row,lines);
        for (var line : lines) {
            for (int hour=line.startHour(); hour<line.endHour(); hour++) {
                try {
                    db.update("INSERT INTO erp_room_slot(room_code,meeting_date,slot_hour,booking_id) VALUES(?,?,?,?)",
                        line.roomCode(),row.meetingDate(),hour,row.id());
                } catch (DuplicateKeyException conflict) {
                    throw new ServiceException(line.roomName()+" "+hour+" 时已被占用，请退回修改或稍后重试");
                }
            }
        }
    }

    public void cancel(BookingVo row,List<RoomLine> lines) {
        future(row.meetingDate(),lines);
        int removed = db.update("DELETE FROM erp_room_slot WHERE booking_id=?",row.id());
        if (removed!=lines.stream().mapToInt(l -> l.endHour()-l.startHour()).sum())
            throw new ServiceException("占用记录与预约明细不一致");
    }
}
