package com.financetracker.ledger;

import java.math.BigDecimal;

/** In-memory line used by {@link JournalService#balanced} before persistence. */
public record JournalLineDraft(
        int lineNo,
        String side,
        String accountCode,
        BigDecimal amount,
        String currency
) {}
