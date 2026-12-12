package com.financetracker.ledger;

import java.time.LocalDate;
import java.util.List;

public record JournalEntryDto(
        String id,
        LocalDate entryDate,
        String sourceType,
        String sourceId,
        String memo,
        String currency,
        String contentSha256,
        String calculationId,
        String reversalOf,
        List<JournalLineDto> lines
) {}
