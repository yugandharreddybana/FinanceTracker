package com.financetracker.ledger;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

@Data
@Entity
@Table(
    name = "ledger_accounts",
    schema = "finance_app",
    uniqueConstraints = @UniqueConstraint(name = "uq_ledger_user_code", columnNames = {"user_id", "code"})
)
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class LedgerAccount {
    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "user_id", nullable = false)
    private String userId;

    @Column(nullable = false, length = 64)
    private String code;

    @Column(nullable = false)
    private String name;

    @Column(name = "account_class", nullable = false, length = 16)
    private String accountClass;

    @Column(nullable = false, length = 3)
    private String currency;

    @Column(name = "linked_entity_type", length = 32)
    private String linkedEntityType;

    @Column(name = "linked_entity_id")
    private String linkedEntityId;

    @Column(name = "is_system", nullable = false)
    @Builder.Default
    private boolean systemAccount = false;

    @Column(nullable = false)
    @Builder.Default
    private boolean deleted = false;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }
}
