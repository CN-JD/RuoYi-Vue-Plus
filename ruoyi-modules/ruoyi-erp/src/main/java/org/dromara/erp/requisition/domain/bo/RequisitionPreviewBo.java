package org.dromara.erp.requisition.domain.bo;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.math.BigDecimal;
import java.util.List;

public record RequisitionPreviewBo(@NotNull @PositiveOrZero Integer revision,
    @NotBlank @Size(max=500) String text, @NotNull @Valid Draft base) implements PreviewFields {

    public record Draft(LocalDate applyDate, @Size(max=200) String reason,
        @NotNull @Size(max=100) List<@NotNull @Valid Line> items) implements PreviewFields {}

    public record Line(@NotBlank @Size(max=64) String itemCode,
        @Min(1) @Max(1000000) @Digits(integer=7, fraction=0) BigDecimal quantity) implements PreviewFields {}
}

interface PreviewFields {
    @JsonAnySetter
    default void reject(String key, Object value) {
        throw new IllegalArgumentException("预览包含不支持的字段");
    }
}
