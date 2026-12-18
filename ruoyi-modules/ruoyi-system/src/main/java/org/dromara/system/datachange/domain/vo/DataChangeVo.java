package org.dromara.system.datachange.domain.vo;

import io.github.linpeilie.annotations.AutoMapper;
import io.swagger.v3.oas.annotations.media.Schema;
import java.io.Serial;
import java.io.Serializable;
import java.time.LocalDateTime;
import lombok.Data;
import org.jspecify.annotations.Nullable;
import org.dromara.system.datachange.domain.DataChange;

@Data
@Schema(requiredProperties = {"moduleKey", "bizKey", "operation", "fieldName", "actor", "changedAt"})
@AutoMapper(target = DataChange.class)
public class DataChangeVo implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    private String moduleKey;

    private String bizKey;

    private String operation;

    private String fieldName;

    @Schema(nullable = true)
    private @Nullable String oldValue;

    @Schema(nullable = true)
    private @Nullable String newValue;

    private String actor;

    private LocalDateTime changedAt;
}
