package org.dromara.erp.booking.domain;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

public final class BookingTypes {
    private BookingTypes() {}

    public record Actor(long id, String name, Set<String> permissions) {
        public boolean can(String action) { return permissions.contains(action); }
    }

    public interface Input {
        @com.fasterxml.jackson.annotation.JsonAnySetter
        default void unknown(String name, Object value) {
            throw new IllegalArgumentException("请求包含不可写字段");
        }
    }

    public sealed interface Command extends Input permits BookingSave, Decision, Cancellation {
        Integer version();
    }
    public record RoomInput(@Positive Long id, @NotBlank @Size(max=32) String roomCode,
                            @NotNull @Min(8) @Max(19) Integer startHour,
                            @NotNull @Min(9) @Max(20) Integer endHour) implements Input {}
    public record BookingSave(@Positive Integer version, @NotBlank @Size(max=200) String purpose,
                              @NotNull LocalDate meetingDate,
                              @NotEmpty @Size(max=8) List<@Valid @NotNull RoomInput> rooms) implements Command {}
    public record Decision(@NotNull @Positive Integer version, @Size(max=200) String note) implements Command {}
    public record Cancellation(@NotNull @Positive Integer version, @NotBlank @Size(max=200) String note) implements Command {}
    public record BookingVo(Long id, Long applicantId, String purpose, LocalDate meetingDate, String status,
                            int version, int definitionVersion, List<String> allowedActions) {}
    public record RoomOption(String roomCode, String roomName) {}
    public record RoomLine(Long id, String roomCode, String roomName, int startHour, int endHour) {}
    public record BookingDetail(BookingVo document, List<RoomLine> rooms) {}
    public record BookingEvent(int version, String actionCode, String toStatus, String operatorName,
                               String opinion, String createTime) {}
    public record BookingResult(Long id, int version, String status) {}
}
