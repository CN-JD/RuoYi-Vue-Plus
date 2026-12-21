package org.dromara.system.support;

import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;

/** 系统测试与工程命令使用同一份试点清单。 */
public record FeatureRegistry(List<Feature> modules, List<String> migrations, List<String> install, String version) {
    public static FeatureRegistry load() throws IOException {
        return JsonMapper.builder().build().readValue(Path.of("../../script/baseline/modules.json").toFile(), FeatureRegistry.class);
    }

    public List<Feature> systemFeatures() {
        return modules.stream().filter(f -> f.module() == null || "system".equals(f.module())).toList();
    }

    public record Feature(String key, String model, String table, String template, String route, boolean shared,
                          List<String> dependsOn, boolean paged, boolean readOnly, boolean removable,
                          String module, String detailTable, String migration, String install, String foreignKey, List<String> actions) {
        public String installPath() {
            return install == null ? "update/" + migration : install;
        }

        public String packageName() {
            return "org.dromara." + (module == null ? "system" : module) + "." + key.toLowerCase(Locale.ROOT);
        }
    }
}
