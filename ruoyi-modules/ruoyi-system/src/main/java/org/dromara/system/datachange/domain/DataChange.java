package org.dromara.system.datachange.domain;

import com.baomidou.mybatisplus.annotation.*;
import java.time.LocalDateTime;
import java.io.Serial;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.dromara.common.mybatis.core.domain.BaseEntity;

@Data
@EqualsAndHashCode(callSuper = true)
@TableName("sys_data_change")
public class DataChange extends BaseEntity {

    @Serial
    private static final long serialVersionUID = 1L;

    @TableId(type = IdType.AUTO)
    private Long changeId;

    private String moduleKey;

    private String bizKey;

    private String operation;

    private String fieldName;

    private String oldValue;

    private String newValue;

    private String actor;

    @TableField(insertStrategy = FieldStrategy.NEVER)
    private LocalDateTime changedAt;
}
