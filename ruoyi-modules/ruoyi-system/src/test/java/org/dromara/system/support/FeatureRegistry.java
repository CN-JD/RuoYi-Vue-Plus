package org.dromara.system.support;

import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;

/** 系统测试与工程命令使用同一份试点清单。 */
public record FeatureRegistry(List<Feature> modules, List<String> migrations, String version) {
    public static FeatureRegistry load() throws IOException {
        return JsonMapper.builder().build().readValue(Path.of("../../script/baseline/modules.json").toFile(), FeatureRegistry.class);
    }

    public record Feature(String key, String model, String table, String template, String route, boolean shared,
                          List<String> dependsOn, boolean paged, boolean readOnly, boolean removable) {
        public String packageName() {
            return "org.dromara.system." + key.toLowerCase(Locale.ROOT);
        }
    }
}
