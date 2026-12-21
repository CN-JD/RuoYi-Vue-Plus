package org.dromara.system.category.service.impl;

import java.util.*;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.common.core.utils.MapstructUtils;
import org.dromara.common.mybatis.core.query.QueryBuilder;
import org.dromara.system.category.domain.Category;
import org.dromara.system.category.domain.bo.CategoryBo;
import org.dromara.system.category.domain.vo.CategoryVo;
import org.dromara.system.category.mapper.CategoryMapper;
import org.dromara.system.category.service.ICategoryService;
import org.dromara.system.datachange.service.IDataChangeService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class CategoryServiceImpl implements ICategoryService, org.dromara.system.api.CategoryLookup {
    private final CategoryMapper categoryMapper;
    private final IDataChangeService changes;

    @Override
    public boolean exists(String kind, String code) {
        var category = categoryMapper.selectById(code);
        return category != null && kind.equals(category.getKind());
    }

    @Override
    public List<CategoryVo> queryList() {
        return categoryMapper.selectVoList(QueryBuilder.lambda(Category.class)
            .orderByAsc(Category::getKind)
            .orderByAsc(Category::getSortNum)
            .orderByAsc(Category::getCode)
            .build());
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void insertByBo(CategoryBo bo, String actor) {
        save(bo, false, actor);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updateByBo(CategoryBo bo, String actor) {
        save(bo, true, actor);
    }

    private void save(CategoryBo bo, boolean editing, String actor) {
        var item = MapstructUtils.convert(bo, Category.class);
        // 按固定顺序锁定小型分类树，避免两个并发移动分别通过祖先检查。
        Map<String, Category> tree = new HashMap<>();
        categoryMapper.lockTree().forEach(row -> tree.put(row.getCode(), row));
        Category old = tree.get(item.getCode());
        if (editing != (old != null)) {
            throw new ServiceException(editing ? "分类不存在" : "分类编码已存在");
        }
        if (editing && !old.getKind().equals(item.getKind())) {
            throw new ServiceException("不能更改分类类型");
        }
        Set<String> visited = new HashSet<>();
        visited.add(item.getCode());
        String parent = item.getParentCode();
        while (parent != null) {
            if (!visited.add(parent)) {
                throw new ServiceException("不能移入自身或下级分类");
            }
            var node = tree.get(parent);
            if (node == null || !node.getKind().equals(item.getKind())) {
                throw new ServiceException("请选择同一类型下的有效上级");
            }
            parent = node.getParentCode();
        }
        if (editing) {
            categoryMapper.updateById(item);
        } else {
            categoryMapper.insert(item);
        }
        changes.record("category", item.getCode(), actor, fields(old), fields(item));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteByCode(String code, String actor) {
        var tree = categoryMapper.lockTree();
        var old = tree.stream().filter(row -> row.getCode().equals(code)).findFirst()
            .orElseThrow(() -> new ServiceException("分类不存在"));
        if (tree.stream().anyMatch(row -> code.equals(row.getParentCode()))) {
            throw new ServiceException("请先移除下级分类");
        }
        categoryMapper.deleteById(code);
        changes.record("category", code, actor, fields(old), Map.of());
    }

    private Map<String, String> fields(Category row) {
        return row == null ? Map.of() : Map.of("名称", row.getName(), "类型", row.getKind(),
            "上级", Objects.toString(row.getParentCode(), "根节点"), "排序", String.valueOf(row.getSortNum()));
    }
}
