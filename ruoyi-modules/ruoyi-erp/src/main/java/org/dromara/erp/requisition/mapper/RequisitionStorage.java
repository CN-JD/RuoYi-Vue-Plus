package org.dromara.erp.requisition.mapper;

import org.dromara.erp.support.model.DocumentModel;
import org.dromara.erp.requisition.domain.bo.RequisitionItemBo;
import org.dromara.erp.requisition.domain.bo.RequisitionSaveBo;

/** 此适配器只绑定部署时选定的领用模型。 */
public final class RequisitionStorage {
    public static final java.util.Map<Integer, DocumentModel> RELEASES = DocumentModel.releases("requisition");
    public static final DocumentModel MODEL = RELEASES.get(1);
    static final DocumentModel.Table HEADER = MODEL.root();
    public static final DocumentModel.Child ITEMS = MODEL.child("items");

    static {
        MODEL.verifyInput("request", RequisitionSaveBo.class, "version", "items");
        MODEL.verifyInput("line", RequisitionItemBo.class, "id");
        if (ITEMS.orderColumn() == null || !"erp.officeSupplies".equals(MODEL.value("/queries/supplies/provider"))
            || !"supplies".equals(MODEL.value("/entities/request/collections/items/catalog/query"))) {
            throw new IllegalStateException("领用明细排序或目录与原生适配器不匹配");
        }
    }

    private RequisitionStorage() {}
}
