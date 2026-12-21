package org.dromara.erp.center;

import java.util.Map;

/** Synchronous extension points within the publishing, submission and approval transactions. */
public interface RequestEffect {
    void checkActivation(String code, int target);
    void bind(String code, int version, AppDefinition definition);
    void validate(String code, int version, Map<String, Object> values, long applicant);
    void approved(RequestService.Row row, Map<String, Object> values);
}
