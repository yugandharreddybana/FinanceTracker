package com.financetracker.ledger;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;
import java.time.LocalDate;

@Data
@Entity
@Table(name = "journal_entries", schema = "finance_app")
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JournalEntry {
    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "user_id", nullable = false)
    private String userId;

    @Column(name = "entry_date", nullable = false)
    private LocalDate entryDate;

    @Column(name = "posted_at", nullable = false)
    private Instant postedAt;

    @Column(name = "source_type", nullable = false, length = 40)
    private String sourceType;

    @Column(name = "source_id", nullable = false)
    private String sourceId;

    @Column(columnDefinition = "TEXT")
    private String memo;

    @Column(nullable = false, length = 3)
    private String currency;

    @Column(name = "content_sha256", nullable = false, length = 64)
    private String contentSha256;

    @Column(name = "calculation_id", nullable = false, length = 64)
    private String calculationId;

    @Column(name = "reversal_of", length = 64)
    private String reversalOf;

    @PrePersist
    void onCreate() {
        if (postedAt == null) {
            postedAt = Instant.now();
        }
    }
}
