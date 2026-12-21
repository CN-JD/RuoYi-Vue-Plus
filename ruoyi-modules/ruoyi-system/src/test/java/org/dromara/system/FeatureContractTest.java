package org.dromara.system;

import cn.dev33.satoken.annotation.SaCheckPermission;
import com.baomidou.mybatisplus.annotation.TableName;
import org.dromara.common.core.domain.R;
import org.dromara.common.mybatis.core.domain.BaseEntity;
import org.dromara.common.mybatis.core.mapper.BaseMapperPlus;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.dromara.system.support.FeatureRegistry;
import org.springframework.core.ResolvableType;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;

import java.lang.reflect.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** 验证实际业务包的依赖、权限和读写边界。 */
class FeatureContractTest {
    static List<FeatureRegistry.Feature> features() throws Exception {
        return FeatureRegistry.load().systemFeatures();
    }

    @ParameterizedTest
    @MethodSource("features")
    void verifyFeature(FeatureRegistry.Feature feature) throws Exception {
        String key = feature.key();
        String name = feature.model();
        String table = feature.table();
        String pkg = feature.packageName();
        Class<?> entity = Class.forName(pkg + ".domain." + name);
        Class<?> bo = Class.forName(pkg + ".domain.bo." + name + "Bo");
        Class<?> vo = Class.forName(pkg + ".domain.vo." + name + "Vo");
        Class<?> mapper = Class.forName(pkg + ".mapper." + name + "Mapper");
        Class<?> service = Class.forName(pkg + ".service.I" + name + "Service");
        Class<?> impl = Class.forName(pkg + ".service.impl." + name + "ServiceImpl");
        Class<?> controller = Class.forName(pkg + ".controller." + name + "Controller");
        assertTrue(BaseEntity.class.isAssignableFrom(entity));
        assertEquals(table, entity.getAnnotation(TableName.class).value());
        assertArrayEquals(new Class<?>[]{entity, vo}, ResolvableType.forClass(mapper).as(BaseMapperPlus.class).resolveGenerics());
        assertTrue(service.isAssignableFrom(impl));
        assertTrue(Arrays.stream(controller.getDeclaredFields()).anyMatch(field -> field.getType() == service));
        assertFalse(Arrays.stream(controller.getDeclaredFields())
            .anyMatch(field -> BaseMapperPlus.class.isAssignableFrom(field.getType())));
        for (Method method : service.getDeclaredMethods()) {
            if (!method.getName().startsWith("query") && !method.getName().equals("preview")) {
                assertTrue(impl.getMethod(method.getName(), method.getParameterTypes()).isAnnotationPresent(Transactional.class));
            }
        }
        String route = controller.getAnnotation(RequestMapping.class).value()[0];
        assertEquals("/system/" + key, route);
        StringBuilder sql = new StringBuilder();
        for (String migration : FeatureRegistry.load().migrations()) {
            sql.append(Files.readString(Path.of("../../script/sql/update", migration)));
        }
        assertTrue(sql.toString().contains("'system/" + key + "/index'"));
        for (Method method : controller.getDeclaredMethods()) {
            if (!Modifier.isPublic(method.getModifiers())) continue;
            if (feature.readOnly()) assertNotNull(method.getAnnotation(GetMapping.class), method.toString());
            String action = method.getName().equals("preview") ? "list" : method.getName();
            String permission = "system:" + key + ":" + action;
            assertArrayEquals(new String[]{permission}, method.getAnnotation(SaCheckPermission.class).value(), method.toString());
            assertTrue(sql.toString().contains("'" + permission + "'"), permission);
            assertEquals(R.class, method.getReturnType());
        }
        if (key.equals("dataChange")) {
            assertEquals(1, controller.getDeclaredMethods().length, "审计日志只允许查询");
        }
        if (key.equals("serial")) {
            assertThrows(NoSuchFieldException.class, () -> bo.getDeclaredField("issuedValue"));
            assertThrows(NoSuchFieldException.class, () -> bo.getDeclaredField("lastPeriod"));
        }
    }
}
