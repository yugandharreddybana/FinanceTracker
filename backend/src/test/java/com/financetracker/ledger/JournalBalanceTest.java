package com.financetracker.ledger;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JournalBalanceTest {

    @Test
    void twoEqualLinesBalance() {
        List<JournalLineDraft> lines = List.of(
                new JournalLineDraft(1, "DEBIT", "EXPENSE:Food", bd("10.0000"), "INR"),
                new JournalLineDraft(2, "CREDIT", "ASSET:BANK:SUSPENSE", bd("10.0000"), "INR"));
        assertTrue(JournalService.balanced(lines, "INR"));
    }

    @Test
    void unequalAmountsDoNotBalance() {
        List<JournalLineDraft> lines = List.of(
                new JournalLineDraft(1, "DEBIT", "EXPENSE:Food", bd("10.0000"), "INR"),
                new JournalLineDraft(2, "CREDIT", "ASSET:BANK:SUSPENSE", bd("9.9999"), "INR"));
        assertFalse(JournalService.balanced(lines, "INR"));
    }

    @Test
    void threeLinesThatSumEqualBalance() {
        List<JournalLineDraft> lines = List.of(
                new JournalLineDraft(1, "DEBIT", "EXPENSE:A", bd("4.0000"), "INR"),
                new JournalLineDraft(2, "DEBIT", "EXPENSE:B", bd("6.0000"), "INR"),
                new JournalLineDraft(3, "CREDIT", "ASSET:BANK:SUSPENSE", bd("10.0000"), "INR"));
        assertTrue(JournalService.balanced(lines, "INR"));
    }

    @Test
    void mixedCurrenciesDoNotBalance() {
        List<JournalLineDraft> lines = List.of(
                new JournalLineDraft(1, "DEBIT", "EXPENSE:Food", bd("10.0000"), "INR"),
                new JournalLineDraft(2, "CREDIT", "ASSET:BANK:SUSPENSE", bd("10.0000"), "USD"));
        assertFalse(JournalService.balanced(lines, "INR"));
    }

    @Test
    void emptyLinesDoNotBalance() {
        assertFalse(JournalService.balanced(List.of(), "INR"));
        assertFalse(JournalService.balanced(null, "INR"));
    }

    @Test
    void zeroOrNegativeAmountsDoNotBalance() {
        assertFalse(JournalService.balanced(List.of(
                new JournalLineDraft(1, "DEBIT", "EXPENSE:Food", bd("0.0000"), "INR"),
                new JournalLineDraft(2, "CREDIT", "ASSET:BANK:SUSPENSE", bd("0.0000"), "INR")), "INR"));
        assertFalse(JournalService.balanced(List.of(
                new JournalLineDraft(1, "DEBIT", "EXPENSE:Food", bd("-1.0000"), "INR"),
                new JournalLineDraft(2, "CREDIT", "ASSET:BANK:SUSPENSE", bd("-1.0000"), "INR")), "INR"));
    }

    @Test
    void propertyRandomExpenseLinesBalanceAndDetectShave() {
        Random rnd = new Random(42);
        for (int i = 0; i < 200; i++) {
            BigDecimal amt = BigDecimal.valueOf(rnd.nextInt(1_000_000) + 1, 4)
                    .setScale(4, RoundingMode.HALF_EVEN);
            List<JournalLineDraft> lines = new ArrayList<>();
            lines.add(new JournalLineDraft(1, "DEBIT", "EXPENSE:X", amt, "INR"));
            lines.add(new JournalLineDraft(2, "CREDIT", "ASSET:BANK:SUSPENSE", amt, "INR"));
            assertTrue(JournalService.balanced(lines, "INR"), "iteration " + i);

            List<JournalLineDraft> shaved = List.of(
                    lines.get(0),
                    new JournalLineDraft(2, "CREDIT", "ASSET:BANK:SUSPENSE",
                            amt.subtract(new BigDecimal("0.0001")), "INR"));
            assertFalse(JournalService.balanced(shaved, "INR"), "shaved iteration " + i);
        }
    }

    private static BigDecimal bd(String plain) {
        return new BigDecimal(plain);
    }
}
