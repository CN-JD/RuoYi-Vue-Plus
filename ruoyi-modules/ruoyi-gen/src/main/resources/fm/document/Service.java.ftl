package ${pkg};

public interface ${name}Service {
    ${name}Detail detail(Long id);
    Long save(Long id, String requestId, ${name}Command command);
<#list actions as action>
    void ${action}${name}(Long id, String requestId, ${name}Command.${action?cap_first}Input decision);
</#list>
}
