package com.financetracker.ledger;

public record JournalLineDto(
        int lineNo,
        String side,
        String accountCode,
        String amount,
        String currency
) {}
