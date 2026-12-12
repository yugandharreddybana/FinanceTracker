package com.financetracker.ledger;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface LedgerAccountRepository extends JpaRepository<LedgerAccount, String> {
    Optional<LedgerAccount> findByUserIdAndCodeAndDeletedFalse(String userId, String code);
}
