package com.financetracker.ledger;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface JournalEntryRepository extends JpaRepository<JournalEntry, String> {
    List<JournalEntry> findByUserIdOrderByEntryDateDescPostedAtDesc(String userId, Pageable pageable);

    Optional<JournalEntry> findByIdAndUserId(String id, String userId);

    Optional<JournalEntry> findByUserIdAndSourceTypeAndSourceIdAndReversalOfIsNull(
            String userId, String sourceType, String sourceId);

    boolean existsByUserIdAndSourceTypeAndSourceIdAndReversalOfIsNull(
            String userId, String sourceType, String sourceId);
}
