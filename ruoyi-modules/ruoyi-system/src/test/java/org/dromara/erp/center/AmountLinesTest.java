package org.dromara.erp.center;

import org.dromara.common.core.exception.ServiceException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class AmountLinesTest {
    private final AppDefinition def=new AppDefinition("清单","", List.of(
        new AppDefinition.Field("lines","金额明细","amountLines",true,List.of())),0,"初审",List.of("1"),true,true,null,null);
    private Map<String,String> row(String value) { return Map.of("item","项目","amount",value); }

    @Test
    void boundaryAndRoundTrip() {
        def.validate(null,Set.of("1"));
        var guard=new ReviewPlan.Guard("lines",">","1000");
        ReviewPlan.validateGuard(def,guard,"复核");
        for (String amount:List.of("999.99","1000.00","1000.01")) {
            var input=def.values(Map.of("lines",List.of(row(amount))));
            assertEquals(amount,input.conditions().get("lines"));
            assertEquals(amount.equals("1000.01"),guard.matches(input.conditions()));
            var stored=AppDefinition.JSON.writeValueAsString(input.form());
            Map<String,Object> decoded=AppDefinition.JSON.readValue(stored,new tools.jackson.core.type.TypeReference<>() {});
            assertEquals(input,def.values(decoded));
        }
        assertEquals("0.30",def.values(Map.of("lines",List.of(row("0.1"),row("0.2")))).conditions().get("lines"));
        assertEquals("99999999999999.00",AmountLines.parse("总额",Collections.nCopies(100,row("999999999999.99"))).total());
    }

    @Test
    void rejectsExtraTotalsAndMalformedRows() {
        for (String invalid:List.of("0","-1","1.001","NaN","1e3"," 1","01","1000000000000")) {
            assertThrows(ServiceException.class,()->def.values(Map.of("lines",List.of(row(invalid)))));
        }
        for (Object invalid:List.of("1000",List.of(),Collections.nCopies(101,row("1")),
                List.of(Map.of("item","项目","amount",2)),List.of(Map.of("item"," ","amount","1")),
                List.of(Map.of("item","项目","amount","1001","total","1")))) {
            assertThrows(ServiceException.class,()->def.values(Map.of("lines",invalid)));
        }
        assertThrows(ServiceException.class,()->def.values(Map.of("lines",List.of(row("1001")),"total","1")));
        assertThrows(ServiceException.class,()->ReviewPlan.validateGuard(def,new ReviewPlan.Guard("lines",">","1.001"),"复核"));
    }
}
