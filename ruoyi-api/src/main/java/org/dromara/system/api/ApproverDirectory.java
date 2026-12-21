package org.dromara.system.api;

import java.util.List;

public interface ApproverDirectory {
    record Person(String id, String name) {}
    List<String> leaders(long user, int levels);
    List<String> departmentPeers(long user);
    List<Person> eligible(String permission);
    /** Check one user against current account, role and menu grants, independent of session caches. */
    default boolean eligible(String permission, long userId) {
        return eligible(permission).stream().anyMatch(person -> Long.toString(userId).equals(person.id()));
    }
}
