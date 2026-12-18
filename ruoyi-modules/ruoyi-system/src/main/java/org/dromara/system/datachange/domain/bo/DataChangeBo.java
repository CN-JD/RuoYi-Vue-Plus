package org.dromara.system.datachange.domain.bo;

import java.io.Serial;
import java.io.Serializable;
import lombok.Data;

@Data
public class DataChangeBo implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    private String module;

    private String code;
}
