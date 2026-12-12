package com.financetracker.sync;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.financetracker.util.Guards;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/finance")
@RequiredArgsConstructor
public class TransactionSyncController {

    public static final int MAX_ROWS = 5000;
    public static final int MAX_BYTES = 1_000_000;
    public static final long TTL_SECONDS = 3600L;

    private final CacheEntryRepository cacheEntryRepository;
    private final ObjectMapper objectMapper;

    @PostMapping("/sync-transactions")
    public Map<String, Object> put(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        Object raw = body == null ? null : body.get("transactions");
        if (!(raw instanceof List<?> list)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "transactions must be an array");
        }
        if (list.size() > MAX_ROWS) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,
                    "Too many transactions (max " + MAX_ROWS + ")");
        }
        try {
            String json = objectMapper.writeValueAsString(list);
            if (json.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,
                        "Transaction payload exceeds size limit");
            }
            cacheEntryRepository.save(CacheEntry.builder()
                    .cacheKey("txn_cache:" + userId)
                    .payload(json)
                    .expiresAt(Instant.now().plusSeconds(TTL_SECONDS))
                    .build());
            return Map.of("ok", true, "count", list.size());
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid transactions payload");
        }
    }

    @GetMapping("/sync-transactions")
    public Map<String, Object> get(@RequestHeader("X-User-Id") String userId) {
        Guards.requireUser(userId);
        return cacheEntryRepository.findById("txn_cache:" + userId)
                .filter(entry -> entry.getExpiresAt().isAfter(Instant.now()))
                .map(entry -> {
                    try {
                        Object parsed = objectMapper.readValue(entry.getPayload(), Object.class);
                        return Map.<String, Object>of("transactions", parsed);
                    } catch (Exception ex) {
                        return Map.<String, Object>of("transactions", Collections.emptyList());
                    }
                })
                .orElse(Map.of("transactions", Collections.emptyList()));
    }
}
