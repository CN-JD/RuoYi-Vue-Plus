package org.dromara.erp.requisition.domain.vo;

import java.util.List;
import org.dromara.erp.requisition.domain.bo.RequisitionPreviewBo.Draft;

public record RequisitionPreviewVo(int revision, String traceId, String schemaVersion, String status,
    Draft candidate, List<PreviewChange> changes, List<PreviewIssue> issues) {
    public record PreviewChange(String kind, String itemCode, String evidence) {}
    public record PreviewIssue(String code, String fragment, String message, List<String> choices) {}
}
