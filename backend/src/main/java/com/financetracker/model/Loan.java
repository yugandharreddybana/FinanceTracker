package com.financetracker.model;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.financetracker.config.MoneyJacksonConfig;
import jakarta.persistence.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import java.math.BigDecimal;
import java.util.List;

@Data
@Entity
@Table(name = "loans", schema = "finance_app")
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class Loan {
    @Id
    private String id;

    @Column(name = "user_id", nullable = false)
    private String userId;

    private String name;

    @DecimalMin(value = "0.01", message = "totalAmount must be positive")
    @DecimalMax(value = "999999999.99", message = "totalAmount exceeds maximum")
    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(precision = 18, scale = 4)
    private BigDecimal totalAmount;

    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(precision = 18, scale = 4)
    private BigDecimal remainingAmount;

    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(precision = 18, scale = 4)
    private BigDecimal monthlyEMI;

    // Phase5.0007: bounded interest rate (0–100% APR) — protects amortisation
    // from negative rates (which divide by ((1+r)^n - 1) = 0 → NaN/infinite loop).
    @DecimalMin(value = "0.0", message = "interestRate cannot be negative")
    @DecimalMax(value = "100.0", message = "interestRate cannot exceed 100%")
    @JsonSerialize(using = MoneyJacksonConfig.RateSerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.RateDeserializer.class)
    @Column(precision = 9, scale = 6)
    private BigDecimal interestRate;

    // Phase5.0007: tenure 1–50 years — n=0 would crash the EMI formula.
    @Min(value = 1, message = "tenureYears must be at least 1")
    @Max(value = 50, message = "tenureYears cannot exceed 50")
    private Integer tenureYears;
    private String startDate;
    private String endDate;
    private String category;
    private String color;

    @Column(length = 10)
    private String currency;

    @Valid
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private List<LoanPayment> payments;

    // ISSUE #22 / 4.054 FIX: Soft-delete support
    @Column(nullable = false)
    @Builder.Default
    private Boolean deleted = false;

    @Column(name = "deleted_at")
    private java.time.Instant deletedAt;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class LoanPayment {
        private String date;
        // FLAW #5 FIX: All monetary values use BigDecimal — Double causes IEEE 754
        // floating-point drift on amortization schedules (e.g. 300 payments on a 25yr mortgage).
        // RoundingMode.HALF_EVEN (banker's rounding) must be used on all division operations.
        @Digits(integer = 14, fraction = 4)
        @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
        @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
        private BigDecimal amount;
        @Digits(integer = 14, fraction = 4)
        @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
        @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
        private BigDecimal principal;
        @Digits(integer = 14, fraction = 4)
        @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
        @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
        private BigDecimal interest;
    }
}
