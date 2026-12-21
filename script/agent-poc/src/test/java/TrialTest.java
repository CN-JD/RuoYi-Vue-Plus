import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.ai.openai.*;
import org.springframework.boot.*;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import tools.jackson.databind.json.JsonMapper;

public class TrialTest {
    static final boolean tools = "tools".equals(System.getenv("LAB_MODE"));
    static final AtomicInteger calls = new AtomicInteger();
    public static class Catalog {
        @org.springframework.ai.tool.annotation.Tool(description="查询领用物品目录，返回物品真实代码、名称和单位")
        public String supplies() {
            calls.incrementAndGet();
            return "P001 A4打印纸 80g 包，P002 黑色签字笔 支，P003 蓝色文件夹 个";
        }
    }
    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class Context {}
    interface Call { String run(String system, String text) throws Exception; }
    String url() { return System.getenv("LAB_URL"); }
    String modelName() { return System.getenv("LAB_MODEL"); }
    int tokenLimit() { return "budget".equals(System.getenv("LAB_MODE")) ? 3200 : 1600; }
    OpenAiChatModel spring() {
        return OpenAiChatModel.builder().options(OpenAiChatOptions.builder().baseUrl(url())
            .apiKey(System.getenv("LAB_KEY")).model(modelName()).temperature(0.0).maxTokens(tokenLimit()).build()).build();
    }
    Call build() { throw new UnsupportedOperationException(); }

    @Test void runTrial() throws Exception {
        String engine = System.getProperty("engine");
        String mode = System.getenv().getOrDefault("LAB_MODE","");
        var out = Path.of("target", engine + mode + ".jsonl");
        var json = new JsonMapper();
        var app = new SpringApplication(Context.class);
        app.setWebApplicationType(WebApplicationType.NONE);
        long start = System.nanoTime();
        try (var context = app.run("--spring.ai.mcp.client.enabled=false","--spring.ai.mcp.server.enabled=false",
                "--spring.main.banner-mode=off","--logging.level.root=WARN")) {
            var client = ((TrialTest)Class.forName(engine + "Trial").getDeclaredConstructor().newInstance()).build();
            Files.writeString(out, json.writeValueAsString(Map.of("startupMs",elapsed(start),
                "beans",context.getBeanDefinitionCount(),"java",Runtime.version().toString()))+"\n");
            String system = tools ? "每次先调用 supplies 查询物品目录，再识别领用明细。只输出物品代码和整数数量的JSON对象，名称不匹配返回空对象，不要任何其他文字。" : Files.readString(Path.of("prompt.txt")).strip();
            for (String input : Files.readAllLines(Path.of("target/inputs"+mode+".jsonl"))) {
                calls.set(0);
                long t = System.nanoTime();
                String result;
                try {
                    result = client.run(system,input);
                    if (result == null) result = "NULL";
                } catch (Exception | LinkageError e) {
                    Throwable root = e;
                    while (root.getCause() != null && root != root.getCause()) root = root.getCause();
                    result = "ERROR " + root.getClass().getName();
                    System.err.println(result);
                }
                Files.writeString(out, json.writeValueAsString(Map.of("ms",elapsed(t),"result",result,"toolCalls",calls.get()))+"\n", StandardOpenOption.APPEND);
                if (result.startsWith("ERROR")) break;
            }
        }
    }
    long elapsed(long start) {return Duration.ofNanos(System.nanoTime()-start).toMillis();}
}
