package org.dromara.system.serial;

import org.dromara.common.core.exception.ServiceException;
import org.dromara.system.api.SerialNumberService;
import org.dromara.system.serial.controller.SerialRuleController;
import org.dromara.system.serial.domain.SerialRule;
import org.dromara.system.serial.domain.bo.SerialRuleBo;
import org.dromara.system.serial.service.ISerialRuleService;
import org.dromara.system.support.FeatureDatabaseTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.system.serial.domain.SerialRule.Cycle.*;

class SerialRuleTest extends FeatureDatabaseTest {
    private final SerialRuleBo rule = new SerialRuleBo();
    private ISerialRuleService service;
    private SerialNumberService api;

    @Override
    protected void beforeAuditMigration() {
        jdbc.execute("INSERT INTO sys_serial_rule(code,name,prefix,cycle,width,initial_value,increment_by,enabled,last_period,issued_value) "
            + "VALUES('EXISTING','存量','X','NONE',4,1,2,TRUE,'0',123)");
    }

    @Test
    void upgradePreservesIssuedNumbers() {
        assertEquals("X0125", api.next("EXISTING"));
    }

    @BeforeEach
    void createRule() {
        service = context.getBean(ISerialRuleService.class);
        api = context.getBean(SerialNumberService.class);
        rule.setCode("ORD");
        rule.setName("订单");
        rule.setPrefix("SO");
        rule.setCycle(NONE);
        rule.setWidth(4);
        rule.setInitialValue(3L);
        rule.setIncrementBy(2L);
        rule.setEnabled(true);
        service.insertByBo(rule, "admin");
    }

    @Test
    void previewDoesNotConsumeAndOuterRollbackDoesNotRecycle() {
        assertEquals("SO0003", new SerialRuleController(service).preview(rule).getData());
        tx.executeWithoutResult(status -> {
            assertEquals("SO0003", api.next("ORD"));
            status.setRollbackOnly();
        });
        assertEquals("SO0005", api.next("ORD"));
        assertEquals(5L, service.queryPageList("订单", page).getRows().iterator().next().getIssuedValue());
    }

    @Test
    void auditOnlyConfiguration() {
        api.next("ORD");
        rule.setName("改名");
        service.updateByBo(rule, "editor");
        var result = changes.queryPageList(filter("serial", "ORD"), page);
        assertEquals(8, result.getTotal());
        assertEquals("改名", result.getRows().iterator().next().getNewValue());
        assertEquals("SO0005", api.next("ORD"));
    }

    @Test
    void concurrentAllocations() throws Exception {
        try (var pool = Executors.newFixedThreadPool(8)) {
            List<Future<String>> calls = new ArrayList<>();
            for (int i = 0; i < 64; i++) {
                calls.add(pool.submit(() -> api.next("ORD")));
            }
            Set<String> actual = new HashSet<>();
            for (var call : calls) {
                actual.add(call.get(30, TimeUnit.SECONDS));
            }
            for (int i = 0; i < 64; i++) {
                assertTrue(actual.contains("SO%04d".formatted(3 + 2 * i)));
            }
        }
    }

    @Test
    void protectIssuedNumbers() {
        assertThrows(ServiceException.class, () -> service.insertByBo(rule, "admin"));
        assertThrows(ServiceException.class, () -> api.next("UNKNOWN"));
        api.next("ORD");
        rule.setPrefix("");
        assertThrows(ServiceException.class, () -> service.updateByBo(rule, "admin"));
        rule.setPrefix("SO");
        rule.setEnabled(false);
        service.updateByBo(rule, "admin");
        assertThrows(ServiceException.class, () -> api.next("ORD"));
        rule.setEnabled(true);
        service.updateByBo(rule, "admin");
        assertEquals("SO0005", api.next("ORD"));
    }

    @Test
    void editsBeforeIssueAndExhaustionPreserveState() {
        rule.setPrefix("X");
        rule.setWidth(1);
        rule.setInitialValue(9L);
        rule.setIncrementBy(1L);
        service.updateByBo(rule, "admin");
        assertEquals("X9", api.next("ORD"));
        assertThrows(ServiceException.class, () -> api.next("ORD"));
        var result = service.queryPageList("ORD", page);
        assertEquals(1, result.getTotal());
        assertEquals(9L, result.getRows().iterator().next().getIssuedValue());
    }

    @Test
    void resetAndOverflow() {
        var date = LocalDate.of(2026, 1, 1);
        for (var cycle : List.of(DAY, MONTH, YEAR)) {
            var r = new SerialRule();
            r.setCycle(cycle);
            r.setPrefix("");
            r.setWidth(2);
            r.setInitialValue(1L);
            r.setIncrementBy(1L);
            r.setLastPeriod(r.candidate(date.minusDays(1)).periodKey());
            r.setIssuedValue(99L);
            var today = r.candidate(date);
            assertEquals(1, today.value());
            r.setLastPeriod(today.periodKey());
            assertThrows(ServiceException.class, () -> r.candidate(date));
            assertThrows(ServiceException.class, () -> r.candidate(date.minusDays(1)));
        }
    }
}
