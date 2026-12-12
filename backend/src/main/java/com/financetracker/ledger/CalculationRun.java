package com.financetracker.ledger;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.Map;

@Data
@Entity
@Table(name = "calculation_runs", schema = "finance_app")
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CalculationRun {
    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "user_id", nullable = false)
    private String userId;

    @Column(nullable = false, length = 40)
    private String domain;

    @Column(name = "formula_version", nullable = false, length = 32)
    private String formulaVersion;

    @Column(name = "inputs_sha256", nullable = false, length = 64)
    private String inputsSha256;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "result_json", nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> resultJson;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }
}
