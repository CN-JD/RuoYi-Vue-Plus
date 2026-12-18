package org.dromara.system.usergroup.domain.vo;

import io.github.linpeilie.annotations.AutoMapper;
import io.swagger.v3.oas.annotations.media.Schema;
import java.io.Serial;
import java.io.Serializable;
import java.util.Set;
import lombok.Data;
import org.dromara.system.usergroup.domain.UserGroup;

@Data
@Schema(requiredProperties = {"code", "name", "enabled", "userIds"})
@AutoMapper(target = UserGroup.class)
public class UserGroupVo implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    private String code;

    private String name;

    private Boolean enabled;

    private Set<Long> userIds;
}
