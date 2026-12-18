package org.dromara.system.serial.domain.bo;

import io.github.linpeilie.annotations.AutoMapper;
import jakarta.validation.constraints.*;
import java.io.Serial;
import java.io.Serializable;
import lombok.Data;
import org.dromara.system.serial.domain.SerialRule;
import org.dromara.system.serial.domain.SerialRule.Cycle;

@Data
@AutoMapper(target = SerialRule.class, reverseConvertGenerate = false)
public class SerialRuleBo implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    @NotBlank @Pattern(regexp = "[A-Z][A-Z0-9_]{0,47}")
    private String code;

    @NotBlank @Size(max = 64)
    private String name;

    @NotNull @Pattern(regexp = "[A-Z0-9_-]{0,24}")
    private String prefix;

    @NotNull
    private Cycle cycle;

    @NotNull @Min(1) @Max(15)
    private Integer width;

    @NotNull @Min(1) @Max(999999999999999L)
    private Long initialValue;

    @NotNull @Min(1) @Max(999999999999999L)
    private Long incrementBy;

    @NotNull
    private Boolean enabled;
}
