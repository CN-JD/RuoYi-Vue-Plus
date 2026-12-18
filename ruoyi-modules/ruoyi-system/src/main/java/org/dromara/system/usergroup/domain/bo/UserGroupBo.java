package org.dromara.system.usergroup.domain.bo;

import io.github.linpeilie.annotations.AutoMapper;
import jakarta.validation.constraints.*;
import java.io.Serial;
import java.io.Serializable;
import java.util.Set;
import lombok.Data;
import org.dromara.system.usergroup.domain.UserGroup;

@Data
@AutoMapper(target = UserGroup.class, reverseConvertGenerate = false)
public class UserGroupBo implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    @NotBlank @Pattern(regexp = "[A-Z][A-Z0-9_]{0,47}")
    private String code;

    @NotBlank @Size(max = 64)
    private String name;

    @NotNull
    private Boolean enabled;

    @NotNull @Size(max = 500)
    private Set<@NotNull @Positive Long> userIds;
}
