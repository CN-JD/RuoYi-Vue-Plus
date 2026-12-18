package org.dromara.system.category.domain.bo;

import io.github.linpeilie.annotations.AutoMapper;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.*;
import java.io.Serial;
import java.io.Serializable;
import lombok.Data;
import org.jspecify.annotations.Nullable;
import org.dromara.system.category.domain.Category;

@Data
@AutoMapper(target = Category.class, reverseConvertGenerate = false)
public class CategoryBo implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    @NotBlank @Pattern(regexp = "[A-Z][A-Z0-9_]{0,47}")
    private String code;

    @NotBlank @Size(max = 64)
    private String name;

    @NotBlank @Pattern(regexp = "[A-Z][A-Z0-9_]{0,47}")
    private String kind;

    @Pattern(regexp = "[A-Z][A-Z0-9_]{0,47}")
    @Schema(nullable = true)
    private @Nullable String parentCode;

    @NotNull @Min(0)
    private Integer sortNum;
}
