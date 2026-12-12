package com.financetracker.controller;

import com.financetracker.security.VaultService;
import com.financetracker.security.VaultService.VaultMeta;
import com.financetracker.util.Guards;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/vault/secrets")
@RequiredArgsConstructor
public class VaultController {

    private final VaultService vaultService;

    @PostMapping
    public Map<String, String> store(
            @Valid @RequestBody StoreSecretRequest request,
            @RequestHeader("X-User-Id") String userId) {
        Guards.requireUser(userId);
        String id = vaultService.store(userId, request.getPurpose(), request.getValue());
        return Map.of("id", id);
    }

    @GetMapping
    public List<VaultMeta> list(@RequestHeader("X-User-Id") String userId) {
        Guards.requireUser(userId);
        return vaultService.listMetadata(userId);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(
            @PathVariable String id,
            @RequestHeader("X-User-Id") String userId) {
        Guards.requireUser(userId);
        vaultService.delete(userId, id);
        return ResponseEntity.noContent().build();
    }

    @Data
    public static class StoreSecretRequest {
        @NotBlank
        private String purpose;
        @NotBlank
        private String value;
    }
}
