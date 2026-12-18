package org.dromara.system.datachange;

import org.dromara.system.support.FeatureDatabaseTest;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.IllegalTransactionStateException;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class DataChangeTest extends FeatureDatabaseTest {
    @Test
    void requiresBusinessTransactionAndFiltersByModuleAndBusinessKey() {
        assertThrows(IllegalTransactionStateException.class, () ->
            changes.record("serial", "A", "admin", Map.of(), Map.of("名称", "A")));
        tx.executeWithoutResult(status -> {
            changes.record("serial", "A", "admin", Map.of(), Map.of("名称", "A"));
            changes.record("serial", "B", "admin", Map.of("名称", "B"), Map.of());
            changes.record("category", "A", "admin", Map.of(), Map.of("名称", "A"));
        });
        assertEquals(3, changes.queryPageList(filter(null, null), page).getTotal());
        assertEquals(2, changes.queryPageList(filter("serial", ""), page).getTotal());
        var result = changes.queryPageList(filter("serial", "B"), page);
        assertEquals(1, result.getTotal());
        var deleted = result.getRows().iterator().next();
        assertEquals("DELETE", deleted.getOperation());
        assertNotNull(deleted.getChangedAt());
        assertNull(deleted.getNewValue());
    }
}
