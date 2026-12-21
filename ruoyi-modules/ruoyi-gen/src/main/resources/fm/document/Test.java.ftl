package ${pkg};

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ${name}Test {
    @Test
    void onlyDeclaredStatesAreEditable() {
        for (var status : ${name}Status.values()) {
            assertEquals(java.util.Set.of(<#list editable as state>"${state}"<#sep>,</#list>).contains(status.name()),status.editable());
        }
    }
}
