class ScopeTrial extends TrialTest {
    public static class Inventory {
        @io.agentscope.core.tool.Tool(name="supplies",description="查询领用物品目录，返回物品真实代码、名称和单位",readOnly=true)
        public String supplies() {return new Catalog().supplies();}
    }
    @Override Call build() {
        var model = io.agentscope.extensions.model.openai.OpenAIChatModel.builder().apiKey(System.getenv("LAB_KEY"))
            .baseUrl(url()).modelName(modelName()).stream(false)
            .generateOptions(io.agentscope.core.model.GenerateOptions.builder().temperature(0.0).maxTokens(tokenLimit()).build()).build();
        return (sys,text) -> {
            var agent = io.agentscope.core.ReActAgent.builder().name("requisition").model(model).sysPrompt(sys).maxIters(2);
            if (tools) {
                var toolkit = new io.agentscope.core.tool.Toolkit();
                toolkit.registerTool(new Inventory());
                agent.toolkit(toolkit);
            }
            return agent.build().call(text).block(java.time.Duration.ofSeconds(45)).getTextContent();
        };
    }
}
