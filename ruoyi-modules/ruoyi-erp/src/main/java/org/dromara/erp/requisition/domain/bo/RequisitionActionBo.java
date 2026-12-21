package org.dromara.erp.requisition.domain.bo;

import jakarta.validation.constraints.*;

public record RequisitionActionBo(@NotNull @Positive Integer version, @Size(max = 200) String opinion) implements RequisitionInput {
}

interface RequisitionInput {
    @com.fasterxml.jackson.annotation.JsonAnySetter
    default void rejectUnknown(String name, Object value) {
        throw new IllegalArgumentException("领用请求包含不可写字段");
    }
}
