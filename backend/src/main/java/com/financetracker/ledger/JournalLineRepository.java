package com.financetracker.ledger;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface JournalLineRepository extends JpaRepository<JournalLine, String> {
    List<JournalLine> findByEntryIdOrderByLineNoAsc(String entryId);
}
