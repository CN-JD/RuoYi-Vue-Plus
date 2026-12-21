package org.dromara.system.support;

import cn.dev33.satoken.annotation.SaCheckPermission;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import com.baomidou.mybatisplus.core.config.GlobalConfig;
import com.baomidou.mybatisplus.core.toolkit.GlobalConfigUtils;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.PaginationInnerInterceptor;
import com.github.yulichang.injector.MPJSqlInjector;
import io.github.linpeilie.Converter;
import org.apache.ibatis.mapping.Environment;
import org.dromara.common.core.utils.SpringUtils;
import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.common.mybatis.handler.InjectionMetaObjectHandler;
import org.dromara.system.datachange.domain.bo.DataChangeBo;
import org.dromara.system.datachange.service.IDataChangeService;
import org.dromara.system.service.ISysUserService;
import org.dromara.system.usergroup.mapper.UserGroupMemberMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.mybatis.spring.SqlSessionTemplate;
import org.mybatis.spring.transaction.SpringManagedTransactionFactory;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.core.io.FileSystemResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;

/** 每个测试使用独立的空库，迁移脚本与生产共用。仅替换外部用户范围查询。 */
public abstract class FeatureDatabaseTest {
    @EnableTransactionManagement(proxyTargetClass = true)
    static class Transactions {}

    protected final AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext();
    protected final PageQuery page = new PageQuery(20, 1);
    protected final ISysUserService users = mock(ISysUserService.class);
    protected TransactionTemplate tx;
    protected JdbcTemplate jdbc;
    protected IDataChangeService changes;
    private final String schema = "pilot_" + UUID.randomUUID().toString().replace("-", "");
    private JdbcTemplate server;
    private Connection ddl;

    private DriverManagerDataSource database() {
        String port = System.getenv("PILOT_MYSQL_PORT");
        if (port == null) {
            return new DriverManagerDataSource("jdbc:h2:mem:" + schema + ";MODE=MySQL;LOCK_TIMEOUT=10000", "sa", "");
        }
        String url = "jdbc:mysql://127.0.0.1:" + Integer.parseInt(port) + "/";
        String password = System.getenv("PILOT_MYSQL_PASSWORD");
        var admin = new JdbcTemplate(new DriverManagerDataSource(url, "root", password));
        admin.execute("CREATE DATABASE " + schema + " CHARACTER SET utf8mb4");
        server = admin;
        return new DriverManagerDataSource(url + schema, "root", password);
    }

    @BeforeEach
    protected void openDatabase() throws Exception {
        var ds = database();
        ddl = ds.getConnection();
        jdbc = new JdbcTemplate(new SingleConnectionDataSource(ddl, true));
        var sql = Path.of("../../script/sql");
        String base = Files.readString(sql.resolve("ry_vue.sql"));
        for (String table : List.of("sys_menu", "sys_user")) {
            int start = base.indexOf("create table " + table + " (");
            jdbc.execute(base.substring(start, base.indexOf(";", start)));
        }
        var registry = FeatureRegistry.load();
        for (String migration : registry.install()) {
            if (migration.equals("install/document.sql")) continue;
            if (registry.modules().stream().anyMatch(f -> migration.equals(f.installPath()))) continue;
            if (migration.equals("update/V20261218_003__foundation_audit.sql")) {
                beforeAuditMigration();
            }
            ScriptUtils.executeSqlScript(ddl, new FileSystemResource(sql.resolve(migration)));
        }

        var config = new MybatisConfiguration();
        config.setEnvironment(new Environment("pilot", new SpringManagedTransactionFactory(), ds));
        config.setMapUnderscoreToCamelCase(true);
        var plugins = new MybatisPlusInterceptor();
        plugins.addInnerInterceptor(new PaginationInnerInterceptor());
        config.addInterceptor(plugins);
        GlobalConfigUtils.setGlobalConfig(config, new GlobalConfig().setDbConfig(new GlobalConfig.DbConfig())
            .setSqlInjector(new MPJSqlInjector()).setMetaObjectHandler(new InjectionMetaObjectHandler()));
        var mappers = new ArrayList<Class<?>>();
        mappers.add(UserGroupMemberMapper.class);
        var permissions = new HashSet<String>();
        for (var feature : registry.systemFeatures()) {
            String pkg = feature.packageName();
            String name = feature.model();
            mappers.add(Class.forName(pkg + ".mapper." + name + "Mapper"));
            context.register(Class.forName(pkg + ".service.impl." + name + "ServiceImpl"));
            for (var method : Class.forName(pkg + ".controller." + name + "Controller").getDeclaredMethods()) {
                var grant = method.getAnnotation(SaCheckPermission.class);
                if (grant != null) permissions.addAll(List.of(grant.value()));
            }
        }
        for (var controller : List.of(org.dromara.erp.center.ApplicationController.class,
                                      org.dromara.erp.repair.RepairController.class)) {
            permissions.addAll(List.of(controller.getAnnotation(SaCheckPermission.class).value()));
            for (var method : controller.getDeclaredMethods()) {
                var grant = method.getAnnotation(SaCheckPermission.class);
                if (grant != null) permissions.addAll(List.of(grant.value()));
            }
        }
        permissions.add(org.dromara.erp.repair.RepairService.ACCEPT_PERMISSION);
        assertEquals(permissions, new HashSet<>(jdbc.queryForList("SELECT DISTINCT perms FROM sys_menu", String.class)));
        mappers.forEach(config::addMapper);
        var session = new SqlSessionTemplate(new MybatisSqlSessionFactoryBuilder().build(config));
        var manager = new DataSourceTransactionManager(ds);
        tx = new TransactionTemplate(manager);
        context.register(Transactions.class);
        context.registerBean(DataSourceTransactionManager.class, () -> manager);
        context.registerBean(ISysUserService.class, () -> users);
        context.registerBean(Converter.class, () -> new Converter());
        for (Class<?> mapper : mappers) {
            register(session, mapper);
        }
        configureFeature(ds);
        context.refresh();
        new SpringUtils().setApplicationContext(context);
        changes = context.getBean(IDataChangeService.class);
    }

    protected void installDocument(String key) throws Exception {
        var feature = FeatureRegistry.load().modules().stream().filter(f -> f.key().equals(key)).findFirst().orElseThrow();
        try (var connection = jdbc.getDataSource().getConnection()) {
            ScriptUtils.executeSqlScript(connection, new FileSystemResource("../../script/sql/install/document.sql"));
            ScriptUtils.executeSqlScript(connection, new FileSystemResource("../../script/sql/" + feature.installPath()));
        }
    }

    protected void configureFeature(javax.sql.DataSource ds) throws Exception {}

    /** 需要验证旧版数据升级时在此准备已部署 001 和 002 的记录。 */
    protected void beforeAuditMigration() {}

    private <T> void register(SqlSessionTemplate session, Class<T> type) {
        context.registerBean(type, () -> session.getMapper(type));
    }

    protected DataChangeBo filter(String module, String code) {
        var bo = new DataChangeBo();
        bo.setModule(module);
        bo.setCode(code);
        return bo;
    }

    @AfterEach
    protected void closeDatabase() throws Exception {
        try {
            context.close();
            if (ddl != null) ddl.close();
        } finally {
            if (server != null) server.execute("DROP DATABASE " + schema);
        }
    }
}
