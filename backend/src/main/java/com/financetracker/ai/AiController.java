package com.financetracker.ai;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.financetracker.service.AiUsageService;
import com.financetracker.util.Guards;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/ai")
@RequiredArgsConstructor
public class AiController {

    private final NvidiaClient nvidiaClient;
    private final AiUsageService aiUsageService;
    private final ObjectMapper objectMapper;

    @PostMapping("/process-input")
    public Object processInput(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        consume(userId);
        String input = string(body.get("input"));
        if (input.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Input is required and must be a string");
        }
        if (input.length() > 2000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Input too long (max 2000 characters)");
        }
        String today = java.time.LocalDate.now().toString();
        String text = nvidiaClient.chat(List.of(
                Map.of("role", "system", "content",
                        "Extract finance transactions as JSON {\"transactions\":[{merchant,amount,date,category,type,currency,account}]}. Today=" + today + ". Amounts are decimal strings."),
                Map.of("role", "user", "content", input)
        ), true, 0.2, 2048);
        return parseJson(text);
    }

    @PostMapping("/categorize")
    public Object categorize(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        consume(userId);
        String text = nvidiaClient.chat(List.of(
                Map.of("role", "system", "content",
                        "Return JSON object keyed by transaction id -> [{category,confidence}]. confidence 0-1."),
                Map.of("role", "user", "content", json(body.get("targets")))
        ), true, 0.1, 2048);
        return parseJson(text);
    }

    @PostMapping("/analyze-file")
    public Object analyzeFile(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        consume(userId);
        String type = string(body.get("type"));
        String text = nvidiaClient.chat(List.of(
                Map.of("role", "system", "content",
                        "Parse a " + type + " into JSON {\"transactions\":[{merchant,amount,date,category,type,currency}]}. Amounts are decimal strings."),
                Map.of("role", "user", "content", "mime=" + string(body.get("mimeType")) + " base64Length="
                        + string(body.get("base64Data")).length())
        ), true, 0.2, 2048);
        Object parsed = parseJson(text);
        if (parsed instanceof Map<?, ?> map && map.get("transactions") != null) {
            return map.get("transactions");
        }
        return parsed;
    }

    @PostMapping("/oracle")
    public Map<String, Object> oracle(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        consume(userId);
        String message = string(body.get("message"));
        if (message.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Message is required");
        }
        List<Map<String, String>> messages = new ArrayList<>();
        messages.add(Map.of("role", "system", "content",
                "You are the Finance Oracle. Be concise. Prefer JSON tool intents only when mutating finance data."));
        appendHistory(messages, body.get("history"));
        messages.add(Map.of("role", "user", "content", message));
        String content = nvidiaClient.chat(messages, false, 0.4, 2500);
        return Map.of("content", content);
    }

    @PostMapping("/insights")
    public Object insights(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        consume(userId);
        String text = nvidiaClient.chat(List.of(
                Map.of("role", "system", "content",
                        "Return JSON {\"insights\":[{id,type,title,description,date}]} with exactly 4 items. type in ALERT|WIN|TIP|TREND."),
                Map.of("role", "user", "content", "bank=" + string(body.get("selectedBank"))
                        + " tx=" + json(body.get("transactions")))
        ), true, 0.3, 2048);
        Object parsed = parseJson(text);
        if (parsed instanceof Map<?, ?> map && map.get("insights") != null) {
            return map.get("insights");
        }
        return parsed;
    }

    @PostMapping("/chat")
    public Map<String, Object> chat(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        consume(userId);
        String message = string(body.get("message"));
        if (message.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Message is required");
        }
        List<Map<String, String>> messages = new ArrayList<>();
        messages.add(Map.of("role", "system", "content", "You are a personal finance assistant."));
        appendHistory(messages, body.get("history"));
        messages.add(Map.of("role", "user", "content", message));
        return Map.of("content", nvidiaClient.chat(messages, false, 0.5, 2048));
    }

    @PostMapping(value = "/chat-stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter chatStream(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body,
            jakarta.servlet.http.HttpServletResponse response) {
        Guards.requireUser(userId);
        response.setHeader("X-Accel-Buffering", "no");
        response.setHeader("Cache-Control", "no-cache, no-transform");
        consume(userId);
        String message = string(body.get("message"));
        if (message.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Message is required");
        }
        if (message.length() > 4000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Message too long (max 4000 characters)");
        }
        List<Map<String, String>> messages = new ArrayList<>();
        messages.add(Map.of("role", "system", "content", "You are a personal finance assistant."));
        appendHistory(messages, body.get("history"));
        messages.add(Map.of("role", "user", "content", message));

        SseEmitter emitter = new SseEmitter(60_000L);
        emitter.onTimeout(emitter::complete);
        Thread.startVirtualThread(() -> {
            try {
                nvidiaClient.stream(messages, 0.5, 2500)
                        .doOnNext(chunk -> {
                            try {
                                emitter.send(chunk);
                            } catch (IOException ex) {
                                throw new RuntimeException(ex);
                            }
                        })
                        .blockLast();
                emitter.complete();
            } catch (Exception ex) {
                emitter.completeWithError(ex);
            }
        });
        return emitter;
    }

    @GetMapping("/forecast")
    public Map<String, String> forecastGet() {
        throw new ResponseStatusException(HttpStatus.METHOD_NOT_ALLOWED, "POST only");
    }

    @PostMapping("/forecast")
    public Object forecast(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        consume(userId);
        String text = nvidiaClient.chat(List.of(
                Map.of("role", "system", "content",
                        "Return JSON {\"forecast\":[{year,estimatedNetWorth,confidence,reasoning}]} for years 5,10,20. estimatedNetWorth is a decimal string."),
                Map.of("role", "user", "content", json(body))
        ), true, 0.3, 2048);
        Object parsed = parseJson(text);
        if (parsed instanceof Map<?, ?> map && map.get("forecast") != null) {
            return map.get("forecast");
        }
        return parsed;
    }

    @PostMapping("/tax-suggestions")
    public Object taxSuggestions(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        consume(userId);
        String text = nvidiaClient.chat(List.of(
                Map.of("role", "system", "content",
                        "Return JSON {\"suggestions\":[{title,description,potentialSavings,difficulty}]}. potentialSavings is a decimal string. difficulty easy|medium|hard."),
                Map.of("role", "user", "content", json(body.get("spendingData") != null ? body.get("spendingData") : body))
        ), true, 0.3, 2048);
        Object parsed = parseJson(text);
        if (parsed instanceof Map<?, ?> map && map.get("suggestions") != null) {
            return map.get("suggestions");
        }
        return parsed;
    }

    private void consume(String userId) {
        aiUsageService.consumeOne(userId);
    }

    @SuppressWarnings("unchecked")
    private void appendHistory(List<Map<String, String>> messages, Object historyObj) {
        if (!(historyObj instanceof List<?> history)) {
            return;
        }
        int start = Math.max(0, history.size() - 12);
        for (int i = start; i < history.size(); i++) {
            Object row = history.get(i);
            if (!(row instanceof Map<?, ?> map)) {
                continue;
            }
            String role = String.valueOf(map.get("role"));
            String content = String.valueOf(map.get("content"));
            if ("ai".equals(role) || "assistant".equals(role)) {
                messages.add(Map.of("role", "assistant", "content", content));
            } else {
                messages.add(Map.of("role", "user", "content", content));
            }
        }
    }

    private Object parseJson(String text) {
        try {
            String cleaned = text == null ? "" : text.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "").trim();
            return objectMapper.readValue(cleaned, new TypeReference<Object>() {});
        } catch (Exception ex) {
            Map<String, Object> fallback = new LinkedHashMap<>();
            fallback.put("raw", text);
            return fallback;
        }
    }

    private String json(Object value) {
        try {
            return objectMapper.writeValueAsString(value == null ? Map.of() : value);
        } catch (Exception ex) {
            return "{}";
        }
    }

    private static String string(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }
}
