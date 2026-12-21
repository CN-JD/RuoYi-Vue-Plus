package ${pkg};

public enum ${name}Status {
    ${states?join(", ")};

    public boolean editable() {
        return <#list editable as state>this == ${state}<#sep> || </#list>;
    }
}
