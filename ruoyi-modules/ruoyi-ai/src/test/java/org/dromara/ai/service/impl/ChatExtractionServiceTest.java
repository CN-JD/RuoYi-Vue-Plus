package org.dromara.ai.service.impl;

import com.sun.net.httpserver.HttpServer;
import org.dromara.ai.api.StructuredExtractionService.*;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class ChatExtractionServiceTest {
    @Test
    void acceptsOnlyLiteralSpansFromChatEndpoint() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        var captured = new AtomicReference<String>();
        var response = new AtomicReference<>("""
            {"choices":[{"message":{"content":"{\\"spans\\":[{\\"label\\":\\"ITEM\\",\\"evidence\\":\\"两包纸\\"}]}"}}]}
            """);
        server.createContext("/chat", exchange -> {
            captured.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] bytes = response.get().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200,bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        try {
            var service = new ChatExtractionService("http://127.0.0.1:" + server.getAddress().getPort() + "/chat","test","",4000);
            var request = new ExtractionRequest("demo","两包纸",List.of("ITEM"));
            assertEquals(List.of(new Span("ITEM","两包纸")),service.extract(request));
            assertTrue(captured.get().contains("两包纸"));
            response.set(response.get().replace("ITEM","APPROVE"));
            assertTrue(service.extract(request).isEmpty());
            response.set("invalid");
            assertTrue(service.extract(request).isEmpty());
        } finally {
            server.stop(0);
        }
    }
}
