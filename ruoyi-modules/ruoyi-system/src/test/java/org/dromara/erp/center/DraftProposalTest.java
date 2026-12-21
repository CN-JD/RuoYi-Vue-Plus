package org.dromara.erp.center;

import org.dromara.common.core.exception.ServiceException;
import org.junit.jupiter.api.Test;
import tools.jackson.core.JacksonException;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class DraftProposalTest {
    private final DraftProposal service = new DraftProposal(null, 0, "");
    private static final String RAW = """
        {"fields":[{"label":"部门","type":"text","required":true},{"label":"人数","type":"number","required":false}]}
        """;

    @Test
    void createsOnlySourceFieldsAndPreservesKeysOnRevision() {
        var initial=service.merge(List.of(),"登记部门和人数",RAW);
        var updated=service.merge(initial,"人数改为必填","""
            {"label":"人数","required":true}
            """);
        assertEquals(initial.getFirst(),updated.getFirst());
        assertNotEquals(initial.getFirst().key(),initial.getLast().key());
        assertEquals(initial.getLast().key(),updated.getLast().key());
        assertTrue(updated.getLast().required());
        assertFalse(initial.getLast().required());
    }

    @Test
    void rejectsInventedFieldsAndModelAuthority() {
        assertThrows(ServiceException.class,()->service.merge(List.of(),"登记部门",RAW));
        assertThrows(JacksonException.class,()->service.merge(List.of(),"部门和人数",RAW.replace("\"fields\"","\"reviewers\":[\"1\"],\"fields\"")));
        assertThrows(ServiceException.class,()->service.merge(List.of(),"部门和人数",RAW.replace("number","script")));
        assertThrows(ServiceException.class,()->service.merge(List.of(),"部门和人数",RAW.replace("false","null")));
    }

    @Test
    void rejectsWrongRevisionTargetAndDisabledAdapter() {
        var initial=service.merge(List.of(),"部门和人数",RAW);
        assertThrows(ServiceException.class,()->service.merge(initial,"部门改成选填","""
            {"label":"人数","required":true}
            """));
        assertThrows(ServiceException.class,()->service.suggest("sample",null));
    }
}
