package org.dromara.erp.stocktake.domain;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

public final class StocktakeTypes {
    private StocktakeTypes() {}

    public record Actor(long id, String name, Set<String> permissions) {
        public boolean can(String action) { return permissions.contains(action); }
    }

    public interface Input {
        @com.fasterxml.jackson.annotation.JsonAnySetter
        default void unknown(String name, Object value) {
            throw new IllegalArgumentException("请求包含不可写字段");
        }
    }

    public sealed interface Command extends Input permits StocktakeSave, Decision {
        Integer version();
    }
    public record StockInput(@Positive Long id, @NotBlank @Size(max=32) String skuCode,
                            @NotNull @Min(0) @Max(999999) Integer counted) implements Input {}
    public record StocktakeSave(@Positive Integer version, @NotBlank @Size(max=200) String purpose,
                              @NotNull LocalDate countDate,
                              @NotEmpty @Size(max=8) List<@Valid @NotNull StockInput> items) implements Command {}
    public record Decision(@NotNull @Positive Integer version, @Size(max=200) String note) implements Command {}
    public record StocktakeVo(Long id, Long applicantId, String purpose, LocalDate countDate, String status,
                            int version, int definitionVersion, List<String> allowedActions) {}
    public record StockOption(String skuCode, String skuName, int bookQty) {}
    public record StockLine(Long id, String skuCode, String skuName, int counted, int bookQty) {}
    public record StocktakeDetail(StocktakeVo document, List<StockLine> items) {}
    public record StocktakeEvent(int version, String actionCode, String toStatus, String operatorName,
                               String opinion, String createTime) {}
    public record StocktakeResult(Long id, int version, String status) {}
}
