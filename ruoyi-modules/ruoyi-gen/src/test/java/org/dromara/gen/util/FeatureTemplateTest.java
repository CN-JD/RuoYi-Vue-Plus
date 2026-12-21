package org.dromara.gen.util;

import org.dromara.common.core.utils.SpringUtils;
import org.dromara.common.mybatis.enums.DataBaseType;
import org.dromara.gen.config.properties.GenProperties;
import org.dromara.gen.domain.GenTable;
import org.dromara.gen.domain.GenTableColumn;
import org.junit.jupiter.api.Test;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.core.io.FileSystemResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import tools.jackson.databind.json.JsonMapper;

import javax.tools.ToolProvider;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

class FeatureTemplateTest {
    private static final Path OUTPUT = Path.of("target/feature-baseline");

    @Test
    void generateFromMigrationsAndCompile() throws Exception {
        try (var spring = new GenericApplicationContext();
             var db = DriverManager.getConnection("jdbc:h2:mem:gen;MODE=MySQL;DATABASE_TO_LOWER=TRUE")) {
            spring.registerBean(JsonMapper.class, () -> JsonMapper.builder().build());
            spring.registerBean(GenProperties.class, () -> new GenProperties());
            spring.refresh();
            new SpringUtils().setApplicationContext(spring);
            var sql = Path.of("../../script/sql");
            String base = Files.readString(sql.resolve("ry_vue.sql"));
            int start = base.indexOf("create table sys_menu (");
            try (var stmt = db.createStatement()) {
                stmt.execute(base.substring(start, base.indexOf(";", start)));
            }
            var registry = JsonMapper.builder().build().readTree(Path.of("../../script/baseline/modules.json").toFile());
            for (var migration : registry.get("migrations")) {
                ScriptUtils.executeSqlScript(db, new FileSystemResource(sql.resolve("update/" + migration.asString())));
            }
            List<Path> sources = new ArrayList<>();
            GenTable legacy = null;
            for (var module : registry.get("modules")) {
                String key = module.get("key").asString();
                var fixture = table(db, module.get("table").asString(), key, module.get("model").asString(),
                    module.get("template").asString());
                if ("document".equals(fixture.getTplCategory())) {
                    var detail = table(db, module.get("detailTable").asString(), key, fixture.getClassName() + "Item", "crud");
                    var actions = new ArrayList<String>();
                    module.get("actions").forEach(action -> actions.add(action.asString()));
                    String fk = module.get("foreignKey").asString();
                    var archive = Path.of("../ruoyi-erp/src/main/resources/models/"+key+".releases.json");
                    var definition = JsonMapper.builder().build().readTree(archive.toFile()).path("1");
                    var files = DocumentTemplates.render(fixture, detail, fk, actions, definition);
                    for (String invalid : List.of("missing_id","id","line_no")) {
                        assertThrows(IllegalArgumentException.class, () -> DocumentTemplates.render(fixture, detail, invalid, actions, definition));
                    }
                    assertThrows(IllegalArgumentException.class, () -> DocumentTemplates.render(fixture, detail, fk, List.of("delete"), definition));
                    String controller = files.entrySet().stream().filter(e -> e.getKey().endsWith("Controller.java"))
                        .findFirst().orElseThrow().getValue();
                    for (var action : actions) assertTrue(controller.contains("erp:" + key + ":" + action));
                    assertEquals(actions.size() + 2, controller.split("Idempotency-Key", -1).length - 1);
                    assertEquals(16, files.size());
                    for (var file : files.entrySet()) {
                        var path = OUTPUT.resolve("feature").resolve(file.getKey());
                        Files.createDirectories(path.getParent());
                        Files.writeString(path, file.getValue());
                        if (file.getKey().endsWith(".java")) sources.add(path);
                    }
                    continue;
                }
                sources.addAll(render(fixture));
                if (key.equals("serial")) legacy = fixture;
            }
            var serial = Objects.requireNonNull(legacy);
            serial.setPackageName("org.dromara.system");
            sources.addAll(render(serial));
            compile(sources);
            serial.setPackageName("org.dromara.system.{business}");
            serial.setBusinessName("class");
            assertThrows(IllegalArgumentException.class, () -> TemplateEngineUtils.buildContext(serial));
        }
    }

    private GenTable table(Connection db, String name, String business, String className, String template) throws SQLException {
        var table = new GenTable();
        table.setPackageName("org.dromara.system.{business}");
        table.setModuleName(GenUtils.getModuleName(table.getPackageName()));
        table.setBusinessName(business);
        table.setTableName(name);
        table.setClassName(className);
        table.setFunctionAuthor("test");
        table.setFunctionName(className);
        table.setTplCategory(template);
        table.setOptions(table.isTree() ? """
            {"treeCode":"code","treeParentCode":"parent_code","treeName":"name","treeOrderField":"sort_num"}
            """ : "{}");
        table.setMenuIds(List.of(1L, 2L, 3L, 4L, 5L, 6L));
        var columns = new ArrayList<GenTableColumn>();
        try (var keys = db.getMetaData().getPrimaryKeys(null, null, name);
             var fields = db.getMetaData().getColumns(null, null, name, null)) {
            assertTrue(keys.next());
            String primary = keys.getString("COLUMN_NAME");
            while (fields.next()) {
                var column = new GenTableColumn();
                String field = fields.getString("COLUMN_NAME");
                column.setColumnName(field);
                column.setColumnComment(field);
                column.setColumnType(switch (fields.getInt("DATA_TYPE")) {
                    case Types.VARCHAR -> "varchar(" + fields.getInt("COLUMN_SIZE") + ")";
                    case Types.BOOLEAN -> "tinyint(1)";
                    default -> fields.getString("TYPE_NAME");
                });
                if (primary.equals(field)) {
                    column.setIsPk("1");
                    column.setIsIncrement("YES".equals(fields.getString("IS_AUTOINCREMENT")) ? "1" : "0");
                    table.setPkColumn(column);
                }
                GenUtils.initColumnField(column, table);
                columns.add(column);
            }
        }
        table.setColumns(columns);
        return table;
    }

    private List<Path> render(GenTable table) throws Exception {
        String key = table.getBusinessName();
        boolean feature = table.getPackageName().endsWith(".{business}");
        String suffix = feature ? "/" + key.toLowerCase(Locale.ROOT) : "";
        String pkg = "org.dromara.system" + suffix.replace('/', '.');
        var context = TemplateEngineUtils.buildContext(table);
        assertEquals("system:" + key, context.get("permissionPrefix"));
        var sources = new ArrayList<Path>();
        var templates = TemplateEngineUtils.templatesFor(table.getTplCategory(), DataBaseType.MY_SQL, "vue");
        for (var template : templates) {
            String file = TemplateEngineUtils.getFileName(template.getPathName(), table);
            String source = template.render(context);
            assertFalse(source.isBlank(), file);
            assertFalse(source.contains("{business}"), file);
            Path output = OUTPUT.resolve(feature ? "feature" : "legacy").resolve(file);
            Files.createDirectories(output.getParent());
            Files.writeString(output, source);
            if (file.endsWith(".java")) {
                assertTrue(file.contains(pkg.replace('.', '/') + "/"), file);
                assertTrue(source.startsWith("package " + pkg + "."), file);
                sources.add(output);
            } else if (file.endsWith(".xml")) {
                assertTrue(file.endsWith("mapper/system" + suffix + "/" + table.getClassName() + "Mapper.xml"));
                assertTrue(source.contains(pkg + ".mapper." + table.getClassName() + "Mapper"));
            } else if (file.endsWith(".vue") && feature && table.getPkColumn().getJavaType().equals("String")) {
                assertTrue(source.contains("if (editingKey.value)"), file);
            }
        }
        assertEquals(7, sources.size());
        assertEquals(12, templates.size());
        return sources;
    }

    private void compile(List<Path> sources) throws Exception {
        var compiler = ToolProvider.getSystemJavaCompiler();
        try (var files = compiler.getStandardFileManager(null, Locale.ROOT, StandardCharsets.UTF_8)) {
            var options = List.of("--release", "21", "-classpath", System.getProperty("java.class.path"),
                "-processor", "lombok.launch.AnnotationProcessorHider$AnnotationProcessor", "-d", OUTPUT.resolve("classes").toString());
            assertTrue(compiler.getTask(null, files, null, options, null, files.getJavaFileObjectsFromPaths(sources)).call());
        }
    }
}
