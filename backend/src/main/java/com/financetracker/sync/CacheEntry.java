package com.financetracker.sync;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

@Data
@Entity
@Table(name = "cache_entries", schema = "finance_app")
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CacheEntry {
    @Id
    @Column(name = "cache_key", length = 200)
    private String cacheKey;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private String payload;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;
}
