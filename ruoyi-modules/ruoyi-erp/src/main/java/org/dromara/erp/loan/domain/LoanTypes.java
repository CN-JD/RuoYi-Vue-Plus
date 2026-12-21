package org.dromara.erp.loan.domain;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.Set;

public final class LoanTypes {
    private LoanTypes() {}

    public record Actor(long id, String name, Set<String> permissions) {
        public boolean can(String action) { return permissions.contains(action); }
    }

    public interface Input {
        @com.fasterxml.jackson.annotation.JsonAnySetter
        default void rejectUnknown(String name, Object value) {
            throw new IllegalArgumentException("请求包含不可写字段");
        }
    }

    public sealed interface Command extends Input permits LoanSave, LoanDecision, Handover, ReceiptInput {
        Integer version();
    }
    public record Device(@Positive Long id, @NotBlank @Size(max=48) String deviceCode,
                         @NotNull @Min(1) @Max(1000) Integer quantity) implements Input {}
    public record LoanSave(@Positive Integer version, @NotBlank @Size(max=200) String purpose,
                           @NotEmpty @Size(max=50) List<@NotNull @Valid Device> devices) implements Command {}
    public record LoanDecision(@NotNull @Positive Integer version, @Size(max=200) String note) implements Command {}
    public record Handover(@NotNull @Positive Integer version, @NotBlank @Size(max=200) String reference) implements Command {}
    public record ReceiptInput(@NotNull @Positive Integer version, @NotNull @Positive Long lineId,
                               @NotNull @Min(1) @Max(1000) Integer amount) implements Command {}

    public record LoanVo(Long id, Long borrowerId, String purpose, int version, String status,
                         int definitionVersion, List<String> allowedActions) {}
    public record Balance(Long id, String deviceCode, int quantity, int issued, int returned, int remaining) {}
    public record LoanDetail(LoanVo document, List<Balance> devices) {}
    public record LoanEvent(int version, String actionCode, String fromStatus, String toStatus, String operatorName,
                            String opinion, String createTime, String deviceCode, Integer delta) {}
    public record LoanResult(Long id, int version, String status) {}
}
