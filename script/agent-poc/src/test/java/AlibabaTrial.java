class AlibabaTrial extends TrialTest {
    @Override Call build() {
        var model = spring();
        return (sys,text) -> {
            var agent = com.alibaba.cloud.ai.graph.agent.ReactAgent.builder().name("requisition").model(model).systemPrompt(sys);
            if (tools) agent.methodTools(new Catalog());
            return agent.build().call(text).getText();
        };
    }
}
