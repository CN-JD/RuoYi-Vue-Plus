package org.dromara.system.category.domain.vo;

import io.github.linpeilie.annotations.AutoMapper;
import io.swagger.v3.oas.annotations.media.Schema;
import java.io.Serial;
import java.io.Serializable;
import lombok.Data;
import org.jspecify.annotations.Nullable;
import org.dromara.system.category.domain.Category;

@Data
@Schema(requiredProperties = {"code", "name", "kind", "sortNum"})
@AutoMapper(target = Category.class)
public class CategoryVo implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    private String code;

    private String name;

    private String kind;

    @Schema(nullable = true)
    private @Nullable String parentCode;

    private Integer sortNum;
}
