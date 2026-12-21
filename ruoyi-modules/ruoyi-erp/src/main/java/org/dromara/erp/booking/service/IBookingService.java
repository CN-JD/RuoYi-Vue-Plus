package org.dromara.erp.booking.service;

import org.dromara.common.core.domain.PageResult;
import org.dromara.erp.booking.domain.BookingTypes.*;
import java.util.List;

public interface IBookingService {
    PageResult<BookingVo> list(Actor actor, int page, int size);
    BookingDetail detail(Actor actor, long id);
    BookingDetail task(Actor actor, long taskId, boolean history);
    List<RoomOption> catalog();
    List<Long> reviewers(Actor user, long id);
    List<BookingEvent> history(Actor actor, long id);
    BookingResult execute(Actor actor, String key, Long id, String action, Command body);
}
