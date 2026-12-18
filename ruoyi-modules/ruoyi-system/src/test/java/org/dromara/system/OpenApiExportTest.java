package org.dromara.system;

import org.dromara.system.category.controller.CategoryController;
import org.dromara.system.category.service.ICategoryService;
import org.dromara.system.datachange.controller.DataChangeController;
import org.dromara.system.datachange.service.IDataChangeService;
import org.dromara.system.serial.controller.SerialRuleController;
import org.dromara.system.serial.service.ISerialRuleService;
import org.dromara.system.usergroup.controller.UserGroupController;
import org.dromara.system.usergroup.service.IUserGroupService;
import org.junit.jupiter.api.Test;
import org.springdoc.core.configuration.SpringDocConfiguration;
import org.springdoc.core.properties.SpringDocConfigProperties;
import org.springdoc.webmvc.core.configuration.SpringDocWebMvcConfiguration;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.*;
import org.springframework.mock.web.MockServletContext;
import org.springframework.test.context.support.TestPropertySourceUtils;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.mockito.Mockito.mock;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 用真实 MVC 映射生成 OpenAPI，不启动数据库、Redis 或 HTTP 监听器。 */
class OpenApiExportTest {
    @Configuration(proxyBeanMethods = false)
    @EnableWebMvc
    @EnableConfigurationProperties(SpringDocConfigProperties.class)
    @Import({SpringDocConfiguration.class, SpringDocWebMvcConfiguration.class,
        CategoryController.class, DataChangeController.class, SerialRuleController.class, UserGroupController.class})
    static class ApiConfig {
        @Bean ICategoryService categories() { return mock(ICategoryService.class); }
        @Bean IDataChangeService changes() { return mock(IDataChangeService.class); }
        @Bean ISerialRuleService rules() { return mock(ISerialRuleService.class); }
        @Bean IUserGroupService groups() { return mock(IUserGroupService.class); }
    }

    @Test
    void exportOpenApi() throws Exception {
        try (var context = new AnnotationConfigWebApplicationContext()) {
            context.setServletContext(new MockServletContext());
            TestPropertySourceUtils.addInlinedPropertiesToEnvironment(context,
                "springdoc.default-flat-param-object=true", "springdoc.api-docs.version=OPENAPI_3_0",
                "springdoc.default-produces-media-type=application/json");
            context.register(ApiConfig.class);
            context.refresh();
            var response = MockMvcBuilders.webAppContextSetup(context).build().perform(get("/v3/api-docs"))
                .andExpect(status().isOk()).andReturn().getResponse();
            Files.write(Path.of("target/openapi.json"), response.getContentAsByteArray());
        }
    }
}
