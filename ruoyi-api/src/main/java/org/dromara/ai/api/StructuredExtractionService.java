package org.dromara.ai.api;

import java.util.List;

/** Extract literal spans only. Domain services own interpretation and validation. */
public interface StructuredExtractionService {
    record ExtractionRequest(String task, String text, List<String> labels) {}
    record Span(String label, String evidence) {}
    List<Span> extract(ExtractionRequest request);
}
