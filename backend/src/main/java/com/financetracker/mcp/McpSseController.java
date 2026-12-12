package com.financetracker.mcp;

import com.financetracker.util.Guards;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@RestController
@RequestMapping("/api/finance/mcp")
public class McpSseController {

    private record Channel(String clientId, String userId, SseEmitter emitter) {}

    private final ConcurrentHashMap<String, Channel> channels = new ConcurrentHashMap<>();

    @GetMapping(value = "/sse", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter sse(@RequestHeader("X-User-Id") String userId) {
        Guards.requireUser(userId);
        String clientId = UUID.randomUUID().toString();
        SseEmitter emitter = new SseEmitter(0L);
        Channel channel = new Channel(clientId, userId, emitter);
        channels.put(clientId, channel);

        emitter.onCompletion(() -> channels.remove(clientId, channel));
        emitter.onTimeout(() -> channels.remove(clientId, channel));
        emitter.onError(ex -> channels.remove(clientId, channel));

        try {
            emitter.send(SseEmitter.event()
                    .name("endpoint")
                    .data("/api/finance/mcp/message?clientId=" + clientId));
        } catch (IOException ex) {
            channels.remove(clientId, channel);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "SSE failed");
        }
        return emitter;
    }

    @PostMapping("/message")
    public Map<String, Object> message(
            @RequestHeader("X-User-Id") String userId,
            @RequestParam(value = "clientId", required = false) String clientId,
            @RequestBody Map<String, Object> body,
            HttpServletRequest request) {
        Guards.requireUser(userId);
        if (clientId != null && !clientId.isBlank()) {
            Channel channel = channels.get(clientId);
            if (channel == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown SSE channel");
            }
            if (!userId.equals(channel.userId())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Forbidden");
            }
        }

        String method = body == null ? null : String.valueOf(body.get("method"));
        Object id = body == null ? null : body.get("id");
        if ("tools/list".equals(method)) {
            return Map.of(
                    "jsonrpc", "2.0",
                    "id", id,
                    "result", Map.of("tools", toolsCatalog())
            );
        }
        if ("tools/call".equals(method)) {
            @SuppressWarnings("unchecked")
            Map<String, Object> params = body.get("params") instanceof Map<?, ?> m
                    ? (Map<String, Object>) m
                    : Map.of();
            String name = String.valueOf(params.get("name"));
            @SuppressWarnings("unchecked")
            Map<String, Object> args = params.get("arguments") instanceof Map<?, ?> a
                    ? (Map<String, Object>) a
                    : Map.of();
            Map<String, Object> filtered = McpAllowlist.pickAllowed(name, args);
            // Tool execution stays in-process callers / FE; this endpoint acknowledges allowlisted args.
            return Map.of(
                    "jsonrpc", "2.0",
                    "id", id,
                    "result", Map.of(
                            "content", java.util.List.of(Map.of(
                                    "type", "text",
                                    "text", "accepted:" + name + ":" + filtered.keySet()
                            ))
                    )
            );
        }
        return Map.of(
                "jsonrpc", "2.0",
                "id", id,
                "error", Map.of("code", -32601, "message", "Method not found")
        );
    }

    private static java.util.List<Map<String, Object>> toolsCatalog() {
        return java.util.List.of(
                Map.of("name", "get_transactions", "description", "Get all financial transactions",
                        "inputSchema", Map.of("type", "object", "properties", Map.of())),
                Map.of("name", "get_accounts", "description", "Get all bank accounts and balances",
                        "inputSchema", Map.of("type", "object", "properties", Map.of())),
                Map.of("name", "get_budgets", "description", "Get all budget categories and limits",
                        "inputSchema", Map.of("type", "object", "properties", Map.of())),
                Map.of("name", "create_transaction", "description", "Record a new financial transaction",
                        "inputSchema", Map.of("type", "object", "properties", Map.of(
                                "merchant", Map.of("type", "string"),
                                "amount", Map.of("type", "string"),
                                "type", Map.of("type", "string")
                        ))),
                Map.of("name", "update_budget", "description", "Update a budget (spent is not allowed)",
                        "inputSchema", Map.of("type", "object", "properties", Map.of(
                                "limit", Map.of("type", "string")
                        )))
        );
    }
}
