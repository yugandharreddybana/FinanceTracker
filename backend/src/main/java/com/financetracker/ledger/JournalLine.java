package com.financetracker.ledger;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.financetracker.config.MoneyJacksonConfig;
import jakarta.persistence.*;
import jakarta.validation.constraints.Digits;
import lombok.*;

import java.math.BigDecimal;

@Data
@Entity
@Table(
    name = "journal_lines",
    schema = "finance_app",
    uniqueConstraints = @UniqueConstraint(name = "uq_journal_line_no", columnNames = {"entry_id", "line_no"})
)
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JournalLine {
    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "entry_id", nullable = false, length = 64)
    private String entryId;

    @Column(name = "account_id", nullable = false, length = 64)
    private String accountId;

    @Column(nullable = false, length = 6)
    private String side;

    @Digits(integer = 14, fraction = 4)
    @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
    @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
    @Column(nullable = false, precision = 18, scale = 4)
    private BigDecimal amount;

    @Column(nullable = false, length = 3)
    private String currency;

    @Column(name = "line_no", nullable = false)
    private int lineNo;
}
