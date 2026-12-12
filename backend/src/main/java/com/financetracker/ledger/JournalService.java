package com.financetracker.ledger;

import com.financetracker.model.Transaction;
import com.financetracker.money.MoneyStrings;
import com.financetracker.repository.BankAccountRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

@Service
@RequiredArgsConstructor
public class JournalService {
    public static final String SOURCE_TRANSACTION = "TRANSACTION";
    public static final String SOURCE_REVERSAL = "TRANSACTION_REVERSAL";
    public static final String SOURCE_SUPERSEDED = "TRANSACTION_SUPERSEDED";

    private final JournalEntryRepository journalEntryRepository;
    private final JournalLineRepository journalLineRepository;
    private final LedgerAccountService ledgerAccountService;
    private final CalculationService calculationService;
    private final BankAccountRepository bankAccountRepository;

    /**
     * Package-visible for unit tests. Rejects empty, non-positive amounts,
     * mixed currencies, or unequal debit/credit totals.
     */
    static boolean balanced(List<JournalLineDraft> lines, String currency) {
        if (lines == null || lines.isEmpty()) {
            return false;
        }
        if (currency == null || !currency.matches("^[A-Z]{3}$")) {
            return false;
        }
        BigDecimal debits = BigDecimal.ZERO;
        BigDecimal credits = BigDecimal.ZERO;
        for (JournalLineDraft line : lines) {
            if (line == null || line.amount() == null) {
                return false;
            }
            if (line.amount().compareTo(BigDecimal.ZERO) <= 0) {
                return false;
            }
            if (line.currency() == null || !line.currency().equals(currency)) {
                return false;
            }
            if ("DEBIT".equals(line.side())) {
                debits = debits.add(line.amount());
            } else if ("CREDIT".equals(line.side())) {
                credits = credits.add(line.amount());
            } else {
                return false;
            }
        }
        return debits.compareTo(credits) == 0;
    }

    @Transactional(readOnly = true)
    public List<JournalEntryDto> listForUser(String userId, int limit) {
        List<JournalEntry> entries = journalEntryRepository
                .findByUserIdOrderByEntryDateDescPostedAtDesc(userId, PageRequest.of(0, limit));
        List<JournalEntryDto> out = new ArrayList<>(entries.size());
        for (JournalEntry entry : entries) {
            out.add(toDto(entry, journalLineRepository.findByEntryIdOrderByLineNoAsc(entry.getId())));
        }
        return out;
    }

    @Transactional(readOnly = true)
    public JournalEntryDto getForUser(String userId, String id) {
        JournalEntry entry = journalEntryRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Journal entry not found"));
        return toDto(entry, journalLineRepository.findByEntryIdOrderByLineNoAsc(entry.getId()));
    }

    @Transactional
    public JournalEntry postForTransaction(Transaction tx) {
        if (tx == null || tx.getId() == null || tx.getUserId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "transaction required");
        }
        if (tx.getAmount() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "amount required");
        }
        BigDecimal amt = tx.getAmount().abs().setScale(4, RoundingMode.HALF_EVEN);
        if (amt.compareTo(BigDecimal.ZERO) == 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "amount must be positive");
        }

        String currency = normalizeCurrency(tx.getCurrency());
        LocalDate entryDate = tx.getTransactionDate() != null ? tx.getTransactionDate() : LocalDate.now();
        String type = tx.getType() == null ? "" : tx.getType().trim();
        boolean expense = "expense".equalsIgnoreCase(type);
        boolean income = "income".equalsIgnoreCase(type);
        if (!expense && !income) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported transaction type for journal");
        }

        String bankKey = resolveBankKey(tx.getAccount(), tx.getUserId());
        String categoryKey = blankToUncategorized(tx.getCategory());
        String assetCode = "ASSET:BANK:" + bankKey;
        String pnlCode = expense ? "EXPENSE:" + categoryKey : "INCOME:" + categoryKey;

        LedgerAccount asset = ledgerAccountService.ensure(
                tx.getUserId(), assetCode, "ASSET",
                "SUSPENSE".equals(bankKey) ? "Cash suspense" : "Bank " + bankKey,
                currency,
                "SUSPENSE".equals(bankKey) ? null : "BANK_ACCOUNT",
                "SUSPENSE".equals(bankKey) ? null : bankKey,
                true);
        LedgerAccount pnl = ledgerAccountService.ensure(
                tx.getUserId(), pnlCode, expense ? "EXPENSE" : "INCOME",
                (expense ? "Expense " : "Income ") + categoryKey,
                currency, null, null, true);

        List<JournalLineDraft> drafts = new ArrayList<>(2);
        if (expense) {
            drafts.add(new JournalLineDraft(1, "DEBIT", pnl.getCode(), amt, currency));
            drafts.add(new JournalLineDraft(2, "CREDIT", asset.getCode(), amt, currency));
        } else {
            drafts.add(new JournalLineDraft(1, "DEBIT", asset.getCode(), amt, currency));
            drafts.add(new JournalLineDraft(2, "CREDIT", pnl.getCode(), amt, currency));
        }
        if (!balanced(drafts, currency)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Journal entry is not balanced");
        }

        String contentSha = contentSha256(tx.getUserId(), tx.getId(), entryDate, currency, drafts);
        CalculationRun calc = calculationService.recordJournalPost(tx.getUserId(), contentSha, amt);

        String entryId = LedgerIds.next("jrn_");
        JournalEntry entry = JournalEntry.builder()
                .id(entryId)
                .userId(tx.getUserId())
                .entryDate(entryDate)
                .sourceType(SOURCE_TRANSACTION)
                .sourceId(tx.getId())
                .memo(tx.getMerchant())
                .currency(currency)
                .contentSha256(contentSha)
                .calculationId(calc.getId())
                .build();
        journalEntryRepository.save(entry);

        for (JournalLineDraft draft : drafts) {
            LedgerAccount account = draft.accountCode().equals(asset.getCode()) ? asset : pnl;
            journalLineRepository.save(JournalLine.builder()
                    .id(LedgerIds.next("jln_"))
                    .entryId(entryId)
                    .accountId(account.getId())
                    .side(draft.side())
                    .amount(draft.amount())
                    .currency(currency)
                    .lineNo(draft.lineNo())
                    .build());
        }
        return entry;
    }

    /**
     * Reverse the current original TRANSACTION entry, mark it SUPERSEDED,
     * then post a fresh original for the updated transaction row.
     */
    @Transactional
    public void replaceForTransaction(Transaction tx) {
        reverseAndSupersede(tx.getUserId(), tx.getId());
        postForTransaction(tx);
    }

    /** Reverse + supersede only (used by delete). */
    @Transactional
    public void reverseAndSupersede(String userId, String transactionId) {
        Optional<JournalEntry> originalOpt = journalEntryRepository
                .findByUserIdAndSourceTypeAndSourceIdAndReversalOfIsNull(
                        userId, SOURCE_TRANSACTION, transactionId);
        if (originalOpt.isEmpty()) {
            return;
        }
        JournalEntry original = originalOpt.get();
        postReversal(original);
        original.setSourceType(SOURCE_SUPERSEDED);
        journalEntryRepository.save(original);
    }

    private void postReversal(JournalEntry original) {
        List<JournalLine> lines = journalLineRepository.findByEntryIdOrderByLineNoAsc(original.getId());
        if (lines.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Journal entry has no lines");
        }

        List<JournalLineDraft> drafts = new ArrayList<>(lines.size());
        for (JournalLine line : lines) {
            LedgerAccount account = ledgerAccountService.ensureLookup(line.getAccountId());
            String flipped = "DEBIT".equals(line.getSide()) ? "CREDIT" : "DEBIT";
            drafts.add(new JournalLineDraft(
                    line.getLineNo(), flipped, account.getCode(), line.getAmount(), line.getCurrency()));
        }
        if (!balanced(drafts, original.getCurrency())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Journal entry is not balanced");
        }

        String contentSha = sha256Hex("rev|" + original.getId() + "|" + original.getContentSha256());
        CalculationRun calc = calculationService.recordJournalPost(
                original.getUserId(), contentSha, lines.get(0).getAmount());

        String entryId = LedgerIds.next("jrn_");
        JournalEntry reversal = JournalEntry.builder()
                .id(entryId)
                .userId(original.getUserId())
                .entryDate(original.getEntryDate())
                .sourceType(SOURCE_REVERSAL)
                .sourceId(original.getId())
                .memo("Reversal of " + original.getId())
                .currency(original.getCurrency())
                .contentSha256(contentSha)
                .calculationId(calc.getId())
                .reversalOf(original.getId())
                .build();
        journalEntryRepository.save(reversal);

        for (int i = 0; i < lines.size(); i++) {
            JournalLine src = lines.get(i);
            JournalLineDraft draft = drafts.get(i);
            journalLineRepository.save(JournalLine.builder()
                    .id(LedgerIds.next("jln_"))
                    .entryId(entryId)
                    .accountId(src.getAccountId())
                    .side(draft.side())
                    .amount(src.getAmount())
                    .currency(src.getCurrency())
                    .lineNo(draft.lineNo())
                    .build());
        }
    }

    private JournalEntryDto toDto(JournalEntry entry, List<JournalLine> lines) {
        List<JournalLineDto> lineDtos = new ArrayList<>(lines.size());
        for (JournalLine line : lines) {
            LedgerAccount account = ledgerAccountService.ensureLookup(line.getAccountId());
            lineDtos.add(new JournalLineDto(
                    line.getLineNo(),
                    line.getSide(),
                    account.getCode(),
                    MoneyStrings.plain(line.getAmount(), 4),
                    line.getCurrency()));
        }
        return new JournalEntryDto(
                entry.getId(),
                entry.getEntryDate(),
                entry.getSourceType(),
                entry.getSourceId(),
                entry.getMemo(),
                entry.getCurrency(),
                entry.getContentSha256(),
                entry.getCalculationId(),
                entry.getReversalOf(),
                lineDtos);
    }

    private String resolveBankKey(String accountRef, String userId) {
        if (accountRef == null || accountRef.isBlank() || userId == null) {
            return "SUSPENSE";
        }
        if (bankAccountRepository.findByIdAndUserId(accountRef, userId).isPresent()) {
            return accountRef;
        }
        return "SUSPENSE";
    }

    private static String blankToUncategorized(String category) {
        if (category == null || category.isBlank()) {
            return "UNCATEGORIZED";
        }
        return category.trim();
    }

    private static String normalizeCurrency(String currency) {
        if (currency != null && currency.trim().toUpperCase(Locale.ROOT).matches("^[A-Z]{3}$")) {
            return currency.trim().toUpperCase(Locale.ROOT);
        }
        return "INR";
    }

    static String contentSha256(
            String userId,
            String transactionId,
            LocalDate entryDate,
            String currency,
            List<JournalLineDraft> drafts) {
        StringBuilder sb = new StringBuilder();
        sb.append("v1|").append(userId).append("|TRANSACTION|").append(transactionId)
                .append('|').append(entryDate).append('|').append(currency);
        for (JournalLineDraft d : drafts) {
            sb.append('|').append(d.lineNo()).append(':').append(d.side()).append(':')
                    .append(d.accountCode()).append(':').append(MoneyStrings.plain(d.amount(), 4));
        }
        return sha256Hex(sb.toString());
    }

    private static String sha256Hex(String utf8) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(utf8.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    public static boolean isJournalRelevantUpdate(java.util.Set<String> keys) {
        if (keys == null || keys.isEmpty()) {
            return false;
        }
        return keys.contains("amount")
                || keys.contains("type")
                || keys.contains("category")
                || keys.contains("account")
                || keys.contains("currency")
                || keys.contains("date");
    }
}
