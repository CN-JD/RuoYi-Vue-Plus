class SpringTrial extends TrialTest {
    @Override Call build() {
        var chat = org.springframework.ai.chat.client.ChatClient.create(spring());
        return (sys,text) -> {
            var request = chat.prompt().system(sys).user(text);
            if (tools) request.tools(new Catalog());
            return request.call().content();
        };
    }
}
