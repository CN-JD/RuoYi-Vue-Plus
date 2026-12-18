package org.dromara.system.category.mapper;

import org.apache.ibatis.annotations.Select;
import org.dromara.common.mybatis.core.mapper.BaseMapperPlus;
import org.dromara.system.category.domain.Category;
import org.dromara.system.category.domain.vo.CategoryVo;

import java.util.List;

public interface CategoryMapper extends BaseMapperPlus<Category, CategoryVo> {
    @Select("SELECT * FROM sys_category ORDER BY code FOR UPDATE")
    List<Category> lockTree();
}
