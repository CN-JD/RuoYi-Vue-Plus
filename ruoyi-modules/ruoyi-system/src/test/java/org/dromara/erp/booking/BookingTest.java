package org.dromara.erp.booking;

import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.booking.domain.BookingTypes.*;
import org.dromara.erp.booking.service.IBookingService;
import org.dromara.erp.booking.service.impl.BookingServiceImpl;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.system.support.*;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import javax.sql.DataSource;
import java.util.*;
import java.time.LocalDate;
import org.dromara.erp.booking.service.impl.BookingCalendar;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;

class BookingTest extends FeatureDatabaseTest {
    private IBookingService service;
    private final Actor owner = new Actor(21,"owner",Set.of("list","query","history","add","edit","submit","cancel","approve"));
    private final LocalDate date = LocalDate.now().plusDays(10);

    @Override
    protected void configureFeature(DataSource ds) throws Exception {
        installDocument("booking");
        context.registerBean(JdbcTemplate.class, () -> new JdbcTemplate(ds));
        context.register(DocumentRequests.class, BookingCalendar.class, BookingServiceImpl.class);
    }

    @BeforeEach
    void prepare() {
        service = context.getBean(IBookingService.class);
        jdbc.execute("INSERT INTO sys_user(user_id,user_name,nick_name,status) VALUES(21,'owner','申请','0'),(22,'manager','审批','0'),(23,'keeper','保管','0')");
        jdbc.execute("INSERT INTO erp_room(room_code,room_name) VALUES('A','小会议室'),('B','大会议室')");
    }

    private String key() { return UUID.randomUUID().toString(); }
    private BookingResult call(Actor actor, Long id, String action, Command body) {
        return service.execute(actor,key(),id,action,body);
    }
    private BookingSave draft(RoomInput... rooms) {
        return new BookingSave(null,"例会",date,List.of(rooms));
    }

    @Test
    void scopedReadsAndLockedWritesAgree() {
        var doc = call(owner, null, "add", draft(new RoomInput(null, "A", 9, 11)));
        var other = new Actor(22, "other", owner.permissions());
        var audit = new Actor(23, "audit", Set.of("audit", "list", "query"));
        assertEquals(0, service.list(other, 1, 10).getTotal());
        assertEquals(1, service.list(audit, 1, 10).getTotal());
        assertTrue(service.detail(audit, doc.id()).document().allowedActions().isEmpty());
        assertThrows(ServiceException.class, () -> service.history(other, doc.id()));
        assertThrows(ServiceException.class, () -> call(other, doc.id(), "submit", new Decision(1, null)));
        assertThrows(ServiceException.class, () -> service.list(owner, 1, 101));
        assertThrows(ServiceException.class, () -> service.list(owner, 0, 10));
        assertEquals(1, service.list(owner, 1, 100).getRows().size());
        assertTrue(service.list(owner, 2, 1).getRows().isEmpty());
        assertEquals(1, service.detail(owner, doc.id()).document().version());
    }

    @Test
    void validationAndReplay() {
        var room = new RoomInput(null,"A",9,11);
        var input = draft(room);
        var token = key();
        var doc = service.execute(owner,token,null,"add",input);
        assertEquals(doc,service.execute(owner,token,null,"add",input));
        assertThrows(ServiceException.class, () -> service.execute(owner,token,null,"add",draft(new RoomInput(null,"B",9,11))));
        assertThrows(IllegalArgumentException.class, () -> input.unknown("status","RESERVED"));
        for (var bad : List.of(draft(room,room),draft(new RoomInput(null,"A",10,10)),
            draft(new RoomInput(null,"Z",9,11)),new BookingSave(null,"已过期",date.minusDays(20),List.of(room))))
            assertThrows(ServiceException.class, () -> call(owner,null,"add",bad));
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM erp_booking",Integer.class));
        var other = new Actor(22,"other",owner.permissions());
        assertThrows(ServiceException.class, () -> service.detail(other,doc.id()));
        assertThrows(ServiceException.class, () -> call(owner,doc.id(),"submit",new Decision(1,null)));
        assertEquals(1,service.history(owner,doc.id()).size());
    }

    @Test
    void adjacentIntervalsAndRollback() {
        var calendar = context.getBean(BookingCalendar.class);
        var tx = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
        for (var interval : List.of(draft(new RoomInput(null,"B",9,11)),draft(new RoomInput(null,"B",11,12)))) {
            var d = service.detail(owner,call(owner,null,"add",interval).id());
            tx.executeWithoutResult(s -> calendar.reserve(d.document(),d.rooms()));
        }
        var conflict = draft(new RoomInput(null,"A",8,10),new RoomInput(null,"B",10,12));
        var d = service.detail(owner,call(owner,null,"add",conflict).id());
        assertThrows(ServiceException.class, () -> tx.executeWithoutResult(s -> calendar.reserve(d.document(),d.rooms())));
        assertEquals(3,jdbc.queryForObject("SELECT COUNT(*) FROM erp_room_slot",Integer.class));
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM erp_room_slot WHERE room_code='A'",Integer.class));
    }
}
