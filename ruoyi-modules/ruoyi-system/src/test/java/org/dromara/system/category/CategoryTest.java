package org.dromara.system.category;

import org.dromara.common.core.exception.ServiceException;
import org.dromara.system.category.domain.bo.CategoryBo;
import org.dromara.system.category.service.ICategoryService;
import org.dromara.system.support.FeatureDatabaseTest;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class CategoryTest extends FeatureDatabaseTest {
    private CategoryBo item(String code, String parent) {
        var bo = new CategoryBo();
        bo.setCode(code);
        bo.setName("分类" + code);
        bo.setKind("DOC");
        bo.setParentCode(parent);
        bo.setSortNum(0);
        return bo;
    }

    @Test
    void checksAncestorsAndPersistsNullWhenMovedToRoot() {
        var service = context.getBean(ICategoryService.class);
        service.insertByBo(item("A", null), "admin");
        service.insertByBo(item("B", "A"), "admin");
        assertThrows(ServiceException.class, () -> service.deleteByCode("A", "admin"));
        assertThrows(ServiceException.class, () -> service.updateByBo(item("A", "B"), "admin"));
        var crossType = item("C", "A");
        crossType.setKind("ITEM");
        assertThrows(ServiceException.class, () -> service.insertByBo(crossType, "admin"));
        service.updateByBo(item("B", null), "editor");
        service.deleteByCode("A", "admin");
        assertNull(service.queryList().getFirst().getParentCode());
        service.deleteByCode("B", "admin");
        assertTrue(service.queryList().isEmpty());
    }

    @Test
    void onlyChangedFieldsAreLoggedAndRollbackIsAtomic() {
        var service = context.getBean(ICategoryService.class);
        var bo = item("A", null);
        service.insertByBo(bo, "admin");
        bo.setName("新名称");
        tx.executeWithoutResult(status -> {
            service.updateByBo(bo, "editor");
            status.setRollbackOnly();
        });
        assertEquals("分类A", service.queryList().getFirst().getName());
        var query = filter("category", "A");
        assertEquals(4, changes.queryPageList(query, page).getTotal());
        service.updateByBo(bo, "editor");
        service.updateByBo(bo, "editor");
        var log = changes.queryPageList(query, page);
        assertEquals(5, log.getTotal());
        var latest = log.getRows().iterator().next();
        assertEquals("分类A", latest.getOldValue());
        assertEquals("新名称", latest.getNewValue());
        assertEquals("editor", latest.getActor());
        assertNotNull(jdbc.queryForObject("SELECT create_time FROM sys_category WHERE code='A'", String.class));
    }
}
