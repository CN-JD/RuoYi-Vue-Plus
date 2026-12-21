package org.dromara.system;

import org.dromara.system.support.FeatureRegistry;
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
    @Import({SpringDocConfiguration.class, SpringDocWebMvcConfiguration.class})
    static class ApiConfig {
    }

    @Test
    void exportOpenApi() throws Exception {
        try (var context = new AnnotationConfigWebApplicationContext()) {
            context.setServletContext(new MockServletContext());
            TestPropertySourceUtils.addInlinedPropertiesToEnvironment(context,
                "springdoc.default-flat-param-object=true", "springdoc.api-docs.version=OPENAPI_3_0",
                "springdoc.default-produces-media-type=application/json");
            context.register(ApiConfig.class);
            var repair = org.dromara.erp.repair.RepairService.class;
            context.register(org.dromara.erp.repair.RepairController.class);
            context.addBeanFactoryPostProcessor(factory -> factory.registerSingleton(repair.getName(), mock(repair)));
            var preview = org.dromara.erp.requisition.service.IRequisitionPreviewService.class;
            context.register(org.dromara.erp.support.ReviewerNames.class);
            context.addBeanFactoryPostProcessor(factory -> factory.registerSingleton(preview.getName(), mock(preview)));
            for (var feature : FeatureRegistry.load().modules()) {
                String pkg = feature.packageName();
                context.register(Class.forName(pkg + ".controller." + feature.model() + "Controller"));
                var service = Class.forName(pkg + ".service.I" + feature.model() + "Service");
                context.addBeanFactoryPostProcessor(factory -> factory.registerSingleton(service.getName(), mock(service)));
            }
            context.refresh();
            var response = MockMvcBuilders.webAppContextSetup(context).build().perform(get("/v3/api-docs"))
                .andExpect(status().isOk()).andReturn().getResponse();
            Files.write(Path.of("target/openapi.json"), response.getContentAsByteArray());
        }
    }
}
