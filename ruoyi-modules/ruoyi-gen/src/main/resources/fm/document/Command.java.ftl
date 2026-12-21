package ${pkg};

import java.util.List;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public record ${name}Command(@Positive Integer version${headerInputs},
    @NotEmpty @Size(max=${maximum?c}) List< @NotNull @Valid Line> ${collection}) {
    public record Line(@Positive Long id${lineInputs}) {}
<#list actions as action>
    public record ${action?cap_first}Input(@Positive int version${commands[action]}) {}
</#list>
}
