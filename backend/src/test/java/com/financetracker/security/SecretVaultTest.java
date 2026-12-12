package com.financetracker.security;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.HexFormat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SecretVaultTest {

    private static final String HEX_KEY =
            "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    private SecretVault vault;

    @BeforeEach
    void setUp() {
        vault = new SecretVault(HexFormat.of().parseHex(HEX_KEY));
    }

    @Test
    void roundtrip() {
        SecretVault.EncryptedBlob blob = vault.encrypt("broker-secret", "user-1", "BROKER_TOKEN", (short) 1);
        String plain = vault.decrypt(blob.nonce(), blob.ciphertext(), "user-1", "BROKER_TOKEN", (short) 1);
        assertEquals("broker-secret", plain);
    }

    @Test
    void aadMismatchThrows() {
        SecretVault.EncryptedBlob blob = vault.encrypt("x", "user-1", "BROKER_TOKEN", (short) 1);
        assertThrows(SecretVault.VaultDecryptException.class, () ->
                vault.decrypt(blob.nonce(), blob.ciphertext(), "user-2", "BROKER_TOKEN", (short) 1));
        assertThrows(SecretVault.VaultDecryptException.class, () ->
                vault.decrypt(blob.nonce(), blob.ciphertext(), "user-1", "POLICY_ID", (short) 1));
        assertThrows(SecretVault.VaultDecryptException.class, () ->
                vault.decrypt(blob.nonce(), blob.ciphertext(), "user-1", "BROKER_TOKEN", (short) 2));
    }

    @Test
    void wrongKeyThrows() {
        SecretVault.EncryptedBlob blob = vault.encrypt("x", "user-1", "BROKER_TOKEN", (short) 1);
        byte[] otherKey = HexFormat.of().parseHex(
                "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff");
        SecretVault other = new SecretVault(otherKey);
        assertThrows(SecretVault.VaultDecryptException.class, () ->
                other.decrypt(blob.nonce(), blob.ciphertext(), "user-1", "BROKER_TOKEN", (short) 1));
    }

    @Test
    void twoEncryptsOfSameTextDiffer() {
        SecretVault.EncryptedBlob a = vault.encrypt("same", "user-1", "BROKER_TOKEN", (short) 1);
        SecretVault.EncryptedBlob b = vault.encrypt("same", "user-1", "BROKER_TOKEN", (short) 1);
        assertFalse(java.util.Arrays.equals(a.nonce(), b.nonce()));
        assertFalse(java.util.Arrays.equals(a.ciphertext(), b.ciphertext()));
    }

    @Test
    void propertyFiftyRandomPlaintextsRoundTripAndFlipFails() {
        SecureRandom random = new SecureRandom();
        for (int i = 0; i < 50; i++) {
            byte[] raw = new byte[8 + random.nextInt(64)];
            random.nextBytes(raw);
            String plain = HexFormat.of().formatHex(raw);
            SecretVault.EncryptedBlob blob = vault.encrypt(plain, "u", "MARKET_DATA_KEY", (short) 1);
            assertEquals(plain, vault.decrypt(blob.nonce(), blob.ciphertext(), "u", "MARKET_DATA_KEY", (short) 1));

            byte[] flipped = blob.ciphertext().clone();
            flipped[flipped.length / 2] ^= 0x01;
            assertThrows(SecretVault.VaultDecryptException.class, () ->
                    vault.decrypt(blob.nonce(), flipped, "u", "MARKET_DATA_KEY", (short) 1));
        }
    }

    @Test
    void missingKeyInDevLeavesVaultUnconfigured() {
        SecretVault unset = new SecretVault("", "dev");
        unset.init();
        assertFalse(unset.isConfigured());
    }

    @Test
    void missingKeyInProdFailsBoot() {
        SecretVault unset = new SecretVault("", "prod");
        IllegalStateException ex = assertThrows(IllegalStateException.class, unset::init);
        assertTrue(ex.getMessage().contains("KEY_ENCRYPTION_SECRET"));
    }

    @Test
    void aadBytesMatchSpecFormat() {
        byte[] aad = SecretVault.aad("abc", "BROKER_TOKEN", (short) 1);
        assertEquals("abc|BROKER_TOKEN|1", new String(aad, StandardCharsets.UTF_8));
    }
}
