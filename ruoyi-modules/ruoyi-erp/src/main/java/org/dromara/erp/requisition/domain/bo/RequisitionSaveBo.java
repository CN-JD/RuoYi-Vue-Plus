package org.dromara.erp.requisition.domain.bo;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.List;

public record RequisitionSaveBo(
    @NotNull LocalDate applyDate, @NotBlank @Size(max = 200) String reason,
    @Positive Integer version, @NotEmpty @Size(max = 100) List<@NotNull @Valid RequisitionItemBo> items) implements RequisitionInput {
}
