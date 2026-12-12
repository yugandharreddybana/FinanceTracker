package com.financetracker.ledger;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.financetracker.config.MoneyJacksonConfig;
import jakarta.persistence.*;
import jakarta.validation.constraints.Digits;
import lombok.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/** Entity only — writer arrives in Phase 2.5. */
@Data
@Entity
@Table(
    name = "net_worth_snapshots",
    schema = "finance_app",
    uniqueConstraints = @UniqueConstraint(
        name = "uq_net_worth_user_date_ccy",
        columnNames = {"user_id", "as_of_date", "currency"}
    )
)
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class NetWorthSnapshot {
    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "user_id", nullable = false)
    private String userId;

    @Column(name = "as_of_date", nullable = false)
    private LocalDate asOfDate;

    @Column(nullable = false, length = 3)
    private String currency;

    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(nullable = false, precision = 18, scale = 4)
    private BigDecimal assets;

    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(nullable = false, precision = 18, scale = 4)
    private BigDecimal liabilities;

    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(nullable = false, precision = 18, scale = 4)
    private BigDecimal net;

    @Column(name = "calculation_id", nullable = false, length = 64)
    private String calculationId;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }
}
