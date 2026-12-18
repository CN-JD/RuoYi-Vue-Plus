package org.dromara.system.serial.domain.vo;

import io.github.linpeilie.annotations.AutoMapper;
import io.swagger.v3.oas.annotations.media.Schema;
import java.io.Serial;
import java.io.Serializable;
import lombok.Data;
import org.jspecify.annotations.Nullable;
import org.dromara.system.serial.domain.SerialRule;
import org.dromara.system.serial.domain.SerialRule.Cycle;

@Data
@Schema(requiredProperties = {"code", "name", "prefix", "cycle", "width", "initialValue", "incrementBy", "enabled"})
@AutoMapper(target = SerialRule.class)
public class SerialRuleVo implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    private String code;

    private String name;

    private String prefix;

    private Cycle cycle;

    private Integer width;

    private Long initialValue;

    private Long incrementBy;

    private Boolean enabled;

    @Schema(nullable = true)
    private @Nullable String lastPeriod;

    @Schema(nullable = true)
    private @Nullable Long issuedValue;
}
