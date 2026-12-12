package com.financetracker.ledger;

import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@RequiredArgsConstructor
public class LedgerAccountService {
    private final LedgerAccountRepository ledgerAccountRepository;

    @Transactional(readOnly = true)
    public LedgerAccount ensureLookup(String accountId) {
        return ledgerAccountRepository.findById(accountId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.INTERNAL_SERVER_ERROR, "Ledger account missing: " + accountId));
    }

    @Transactional
    public LedgerAccount ensure(
            String userId,
            String code,
            String accountClass,
            String name,
            String currency,
            String linkedEntityType,
            String linkedEntityId,
            boolean system) {
        String safeCode = truncate(code, 64);
        return ledgerAccountRepository.findByUserIdAndCodeAndDeletedFalse(userId, safeCode)
                .orElseGet(() -> ledgerAccountRepository.save(LedgerAccount.builder()
                        .id(LedgerIds.next("lac_"))
                        .userId(userId)
                        .code(safeCode)
                        .name(truncate(name, 255))
                        .accountClass(accountClass)
                        .currency(currency)
                        .linkedEntityType(linkedEntityType)
                        .linkedEntityId(linkedEntityId)
                        .systemAccount(system)
                        .deleted(false)
                        .build()));
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max);
    }
}
