package com.financetracker.security;

import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.HexFormat;

/**
 * AES-256-GCM helpers for {@code secret_vault}. Nonce is 12 bytes; the 128-bit tag is
 * appended to the ciphertext. AAD is {@code userId|purpose|keyVersion}.
 */
@Slf4j
@Component
public class SecretVault {

    private static final int NONCE_LEN = 12;
    private static final int TAG_BITS = 128;
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";

    private final String hexKey;
    private final String activeProfiles;
    private SecretKey key;
    private boolean configured;

    public SecretVault(
            @Value("${KEY_ENCRYPTION_SECRET:}") String hexKey,
            @Value("${spring.profiles.active:dev}") String activeProfiles) {
        this.hexKey = hexKey == null ? "" : hexKey.trim();
        this.activeProfiles = activeProfiles == null ? "dev" : activeProfiles;
    }

    /** Test constructor with a raw 32-byte key. */
    SecretVault(byte[] keyBytes) {
        this.hexKey = "";
        this.activeProfiles = "dev";
        this.key = new SecretKeySpec(keyBytes, "AES");
        this.configured = true;
    }

    @PostConstruct
    void init() {
        boolean dev = Arrays.stream(activeProfiles.split(","))
                .map(String::trim)
                .anyMatch(p -> p.equalsIgnoreCase("dev"));
        if (hexKey.isEmpty()) {
            if (!dev) {
                throw new IllegalStateException(
                        "KEY_ENCRYPTION_SECRET must be 64 hex chars in non-dev profiles");
            }
            configured = false;
            log.warn("KEY_ENCRYPTION_SECRET unset — vault routes will return 503");
            return;
        }
        if (hexKey.length() != 64 || !hexKey.chars().allMatch(SecretVault::isHex)) {
            if (!dev) {
                throw new IllegalStateException(
                        "KEY_ENCRYPTION_SECRET must be exactly 64 hex characters");
            }
            configured = false;
            log.warn("KEY_ENCRYPTION_SECRET invalid — vault routes will return 503");
            return;
        }
        byte[] keyBytes = HexFormat.of().parseHex(hexKey);
        key = new SecretKeySpec(keyBytes, "AES");
        configured = true;
    }

    public boolean isConfigured() {
        return configured;
    }

    public record EncryptedBlob(byte[] nonce, byte[] ciphertext) {}

    public EncryptedBlob encrypt(String plaintext, String userId, String purpose, short keyVersion) {
        requireConfigured();
        try {
            byte[] nonce = new byte[NONCE_LEN];
            SecureRandom.getInstanceStrong().nextBytes(nonce);
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, nonce));
            cipher.updateAAD(aad(userId, purpose, keyVersion));
            byte[] ciphertext = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            return new EncryptedBlob(nonce, ciphertext);
        } catch (Exception ex) {
            throw new IllegalStateException("Vault encrypt failed", ex);
        }
    }

    public String decrypt(byte[] nonce, byte[] ciphertext, String userId, String purpose, short keyVersion) {
        requireConfigured();
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, nonce));
            cipher.updateAAD(aad(userId, purpose, keyVersion));
            byte[] plain = cipher.doFinal(ciphertext);
            return new String(plain, StandardCharsets.UTF_8);
        } catch (Exception ex) {
            log.error("Vault decrypt failed (no plaintext logged)");
            throw new VaultDecryptException("Vault decrypt failed", ex);
        }
    }

    static byte[] aad(String userId, String purpose, short keyVersion) {
        return (userId + "|" + purpose + "|" + keyVersion).getBytes(StandardCharsets.UTF_8);
    }

    private void requireConfigured() {
        if (!configured || key == null) {
            throw new IllegalStateException("Vault is not configured");
        }
    }

    private static boolean isHex(int c) {
        return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
    }

    public static final class VaultDecryptException extends RuntimeException {
        public VaultDecryptException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
