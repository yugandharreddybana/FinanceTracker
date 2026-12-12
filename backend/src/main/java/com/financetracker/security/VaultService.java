package com.financetracker.security;

import com.financetracker.model.VaultSecret;
import com.financetracker.repository.VaultSecretRepository;
import com.financetracker.security.SecretVault.EncryptedBlob;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class VaultService {

    private static final Set<String> PURPOSES = Set.of(
            "BROKER_TOKEN", "MARKET_DATA_KEY", "POLICY_ID", "STATEMENT_PASSWORD");

    private final SecretVault secretVault;
    private final VaultSecretRepository repository;

    public record VaultMeta(String id, String purpose, short keyVersion, Instant createdAt) {}

    @Transactional
    public String store(String userId, String purpose, String plaintext) {
        ensureConfigured();
        if (purpose == null || !PURPOSES.contains(purpose)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid vault purpose");
        }
        if (plaintext == null || plaintext.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Secret value is required");
        }
        short keyVersion = 1;
        EncryptedBlob blob = secretVault.encrypt(plaintext, userId, purpose, keyVersion);
        String id = UUID.randomUUID().toString().replace("-", "");
        VaultSecret row = VaultSecret.builder()
                .id(id)
                .userId(userId)
                .purpose(purpose)
                .nonce(blob.nonce())
                .ciphertext(blob.ciphertext())
                .keyVersion(keyVersion)
                .createdAt(Instant.now())
                .build();
        repository.save(row);
        return id;
    }

    @Transactional(readOnly = true)
    public List<VaultMeta> listMetadata(String userId) {
        ensureConfigured();
        return repository.findByUserIdOrderByCreatedAtDesc(userId).stream()
                .map(s -> new VaultMeta(
                        s.getId(),
                        s.getPurpose(),
                        s.getKeyVersion() == null ? 1 : s.getKeyVersion(),
                        s.getCreatedAt()))
                .toList();
    }

    @Transactional
    public void delete(String userId, String id) {
        ensureConfigured();
        VaultSecret row = repository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Secret not found"));
        repository.delete(row);
    }

    private void ensureConfigured() {
        if (!secretVault.isConfigured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Vault is not configured");
        }
    }
}
