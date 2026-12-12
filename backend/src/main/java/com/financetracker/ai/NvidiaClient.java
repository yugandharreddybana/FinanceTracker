package com.financetracker.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.financetracker.security.SsrfGuard;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DataBufferUtils;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.server.ResponseStatusException;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.netty.http.client.HttpClient;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class NvidiaClient {

    public static final String NVIDIA_MODEL = "meta/llama-3.3-70b-instruct";

    private static final String NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1";
    private static final String CHAT_COMPLETIONS_PATH = "/chat/completions";
    private static final Duration CHAT_TIMEOUT = Duration.ofSeconds(30);
    private static final Duration STREAM_TIMEOUT = Duration.ofSeconds(60);

    private final String apiKey;
    private final WebClient webClient;

    public NvidiaClient(@Value("${NVIDIA_API_KEY:}") String apiKey) {
        this.apiKey = apiKey == null ? "" : apiKey;
        HttpClient httpClient = HttpClient.create().followRedirect((req, res) -> false);
        this.webClient = WebClient.builder()
                .baseUrl(NVIDIA_BASE_URL)
                .clientConnector(new ReactorClientHttpConnector(httpClient))
                .defaultHeader(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    public String chat(
            List<Map<String, String>> messages,
            boolean jsonMode,
            double temperature,
            int maxTokens) {
        requireConfigured();
        String url = completionsUrl();
        guardUrl(url);

        Map<String, Object> body = completionBody(messages, jsonMode, temperature, maxTokens, false);

        JsonNode root = webClient.post()
                .uri(CHAT_COMPLETIONS_PATH)
                .header(HttpHeaders.AUTHORIZATION, bearer())
                .bodyValue(body)
                .retrieve()
                .onStatus(
                        status -> status.isError(),
                        response -> response.bodyToMono(String.class)
                                .defaultIfEmpty("")
                                .flatMap(
                                        text -> Mono.error(
                                                new ResponseStatusException(
                                                        HttpStatus.BAD_GATEWAY,
                                                        "NVIDIA API error " + response.statusCode().value()))))
                .bodyToMono(JsonNode.class)
                .timeout(CHAT_TIMEOUT)
                .block();

        if (root == null) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Empty response from NVIDIA NIM");
        }
        JsonNode choices = root.path("choices");
        if (!choices.isArray() || choices.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Empty response from NVIDIA NIM");
        }
        JsonNode content = choices.get(0).path("message").path("content");
        return content.isNull() || content.isMissingNode() ? "" : content.asText();
    }

    public Flux<String> stream(List<Map<String, String>> messages, double temperature, int maxTokens) {
        requireConfigured();
        String url = completionsUrl();
        guardUrl(url);

        Map<String, Object> body = completionBody(messages, false, temperature, maxTokens, true);

        return webClient.post()
                .uri(CHAT_COMPLETIONS_PATH)
                .header(HttpHeaders.AUTHORIZATION, bearer())
                .bodyValue(body)
                .exchangeToFlux(
                        response -> {
                            if (response.statusCode().isError()) {
                                return response.bodyToMono(String.class)
                                        .defaultIfEmpty("")
                                        .flatMapMany(
                                                text ->
                                                        Flux.error(
                                                                new ResponseStatusException(
                                                                        HttpStatus.BAD_GATEWAY,
                                                                        "NVIDIA API error "
                                                                                + response.statusCode()
                                                                                        .value())));
                            }
                            return response.bodyToFlux(DataBuffer.class)
                                    .map(
                                            buffer -> {
                                                byte[] bytes =
                                                        new byte[buffer.readableByteCount()];
                                                buffer.read(bytes);
                                                DataBufferUtils.release(buffer);
                                                return new String(bytes, StandardCharsets.UTF_8);
                                            });
                        })
                .timeout(STREAM_TIMEOUT);
    }

    private static String completionsUrl() {
        String base =
                NVIDIA_BASE_URL.endsWith("/")
                        ? NVIDIA_BASE_URL.substring(0, NVIDIA_BASE_URL.length() - 1)
                        : NVIDIA_BASE_URL;
        return base + CHAT_COMPLETIONS_PATH;
    }

    private static void guardUrl(String fullUrl) {
        if (!SsrfGuard.allow(fullUrl)) {
            throw new IllegalArgumentException("Outbound URL is not allowlisted");
        }
    }

    private void requireConfigured() {
        if (apiKey.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "AI service not configured");
        }
    }

    private String bearer() {
        return "Bearer " + apiKey;
    }

    private static Map<String, Object> completionBody(
            List<Map<String, String>> messages,
            boolean jsonMode,
            double temperature,
            int maxTokens,
            boolean stream) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", NVIDIA_MODEL);
        body.put("messages", messages);
        body.put("temperature", temperature);
        body.put("max_tokens", maxTokens);
        body.put("stream", stream);
        if (jsonMode) {
            body.put("response_format", Map.of("type", "json_object"));
        }
        return body;
    }
}