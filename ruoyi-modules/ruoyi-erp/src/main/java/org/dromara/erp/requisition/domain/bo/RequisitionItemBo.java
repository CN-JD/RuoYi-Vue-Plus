package org.dromara.erp.requisition.domain.bo;

import jakarta.validation.constraints.*;

public record RequisitionItemBo(@Positive Long id, @NotBlank String itemCode,
                                @NotNull @Min(1) @Max(1000000) Integer quantity) implements RequisitionInput {
}
