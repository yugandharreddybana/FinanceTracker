package com.financetracker.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@Entity
@Table(name = "secret_vault", schema = "finance_app")
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class VaultSecret {

    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "user_id", nullable = false)
    private String userId;

    @Column(nullable = false, length = 64)
    private String purpose;

    @Column(nullable = false, columnDefinition = "bytea")
    private byte[] nonce;

    @Column(nullable = false, columnDefinition = "bytea")
    private byte[] ciphertext;

    @Column(name = "key_version", nullable = false)
    @Builder.Default
    private Short keyVersion = 1;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
        if (keyVersion == null) {
            keyVersion = 1;
        }
    }
}
