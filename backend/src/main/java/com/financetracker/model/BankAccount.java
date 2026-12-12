package com.financetracker.model;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.financetracker.config.MoneyJacksonConfig;
import jakarta.persistence.*;
import jakarta.validation.constraints.*;
import lombok.*;
import java.math.BigDecimal;
import java.time.Instant;

@Data
@Entity
@Table(name = "bank_accounts", schema = "finance_app")
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class BankAccount {
    @Id
    private String id;

    @Column(name = "user_id", nullable = false)
    private String userId;

    @NotBlank(message = "Account name is required")
    private String name;

    private String type;

    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(precision = 18, scale = 4)
    private BigDecimal balance;

    // ISSUE #6 FIX (from prev commit): Optimistic locking version
    @Version
    @Column(nullable = false)
    private Long version;

    private String bank;
    private String color;

    // ISSUE #21 FIX: lastSynced typed as Instant for timezone-safe staleness detection
    @Column(name = "last_synced")
    private Instant lastSynced;

    @Column(length = 10)
    private String currency;

    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(precision = 18, scale = 4)
    private BigDecimal creditLimit;

    private String dueDate;

    @JsonSerialize(using = MoneyJacksonConfig.RateSerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.RateDeserializer.class)
    @Column(precision = 9, scale = 6)
    private BigDecimal apr;

    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(precision = 18, scale = 4)
    private BigDecimal minPayment;

    private String cardNetwork;
    private String cardNumberLast4;

    private Boolean isJoint;
    private Boolean isPrimary;

    // ISSUE #21 FIX: computed sync status — stale if not synced within 24h
    @Transient
    public String getSyncStatus() {
        if (lastSynced == null) return "NEVER_SYNCED";
        return lastSynced.isBefore(Instant.now().minusSeconds(86400)) ? "STALE" : "FRESH";
    }

    // ISSUE #22 FIX: Soft-delete
    @Column(nullable = false)
    @Builder.Default
    private Boolean deleted = false;

    @Column(name = "deleted_at")
    private Instant deletedAt;
}
