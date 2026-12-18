package org.dromara.system.category.service;

import org.dromara.system.category.domain.bo.CategoryBo;
import org.dromara.system.category.domain.vo.CategoryVo;

import java.util.List;

public interface ICategoryService {
    List<CategoryVo> queryList();

    void insertByBo(CategoryBo bo, String actor);

    void updateByBo(CategoryBo bo, String actor);

    void deleteByCode(String code, String actor);
}
