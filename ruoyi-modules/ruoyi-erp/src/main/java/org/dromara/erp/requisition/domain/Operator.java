package org.dromara.erp.requisition.domain;

import java.util.Set;

/** Only constructed from an authenticated server session. */
public record Operator(long id, long department, String name, boolean admin, Set<String> permissions) {
    public boolean can(String action) {
        return admin || permissions.contains(action);
    }
}
