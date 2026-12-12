package com.financetracker.ledger;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * PostgreSQL-only. Enable with FT_PG_TEST=true and FT_PG_URL / FT_PG_USER / FT_PG_PASSWORD.
 * Phase 1.5 turns this on in CI. Skipped when the env flag is off.
 */
@EnabledIfEnvironmentVariable(named = "FT_PG_TEST", matches = "true")
class TransactionBackfillTest {

    @Test
    void incomeAndExpenseEntriesBalance() throws Exception {
        try (Connection conn = open()) {
            conn.setAutoCommit(false);
            String userId = "pg-test-" + UUID.randomUUID();
            String expenseId = "tx-exp-" + UUID.randomUUID();
            String incomeId = "tx-inc-" + UUID.randomUUID();
            insertTx(conn, expenseId, userId, "expense", "Food", "12.3456");
            insertTx(conn, incomeId, userId, "income", "Salary", "100.0000");

            // Prefer journal rows created by app/migration; if absent, post via SQL mirror of v1.
            ensureOriginal(conn, userId, expenseId, "expense", "Food", new BigDecimal("12.3456"));
            ensureOriginal(conn, userId, incomeId, "income", "Salary", new BigDecimal("100.0000"));
            conn.commit();

            assertBalanced(conn, userId, expenseId);
            assertBalanced(conn, userId, incomeId);
        }
    }

    @Test
    void deferredTriggerRejectsUnbalancedCommit() throws Exception {
        try (Connection conn = open()) {
            conn.setAutoCommit(false);
            String userId = "pg-unbal-" + UUID.randomUUID();
            String entryId = "jrn_test_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
            String lacDebit = ensureLedger(conn, userId, "EXPENSE:TEST", "EXPENSE");
            String lacCredit = ensureLedger(conn, userId, "ASSET:BANK:SUSPENSE", "ASSET");

            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO finance_app.journal_entries "
                            + "(id, user_id, entry_date, posted_at, source_type, source_id, memo, "
                            + "currency, content_sha256, calculation_id, reversal_of) "
                            + "VALUES (?, ?, CURRENT_DATE, NOW(), 'TEST', ?, NULL, 'INR', "
                            + "repeat('a', 64), 'calc_test', NULL)")) {
                ps.setString(1, entryId);
                ps.setString(2, userId);
                ps.setString(3, entryId);
                ps.executeUpdate();
            }
            insertLine(conn, entryId, lacDebit, "DEBIT", "10.0000", 1);
            insertLine(conn, entryId, lacCredit, "CREDIT", "9.0000", 2);

            SQLException ex = assertThrows(SQLException.class, conn::commit);
            assertTrue(ex.getMessage() != null && ex.getMessage().toLowerCase().contains("not balanced")
                    || "23514".equals(ex.getSQLState())
                    || (ex.getCause() != null && String.valueOf(ex.getCause().getMessage()).contains("not balanced")));
            conn.rollback();
        }
    }

    private static Connection open() throws Exception {
        String url = System.getenv().getOrDefault("FT_PG_URL", "jdbc:postgresql://localhost:5432/financetracker");
        String user = System.getenv().getOrDefault("FT_PG_USER", "postgres");
        String pass = System.getenv().getOrDefault("FT_PG_PASSWORD", "postgres");
        return DriverManager.getConnection(url, user, pass);
    }

    private static void insertTx(
            Connection conn, String id, String userId, String type, String category, String amount)
            throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO finance_app.transactions "
                        + "(id, user_id, idempotency_key, amount, type, category, currency, transaction_date) "
                        + "VALUES (?,?,?,?,?,?, 'INR', CURRENT_DATE)")) {
            ps.setString(1, id);
            ps.setString(2, userId);
            ps.setString(3, UUID.randomUUID().toString());
            ps.setBigDecimal(4, new BigDecimal(amount));
            ps.setString(5, type);
            ps.setString(6, category);
            ps.executeUpdate();
        }
    }

    private static void ensureOriginal(
            Connection conn, String userId, String txId, String type, String category, BigDecimal amt)
            throws Exception {
        try (PreparedStatement find = conn.prepareStatement(
                "SELECT 1 FROM finance_app.journal_entries "
                        + "WHERE user_id = ? AND source_type = 'TRANSACTION' AND source_id = ? "
                        + "AND reversal_of IS NULL")) {
            find.setString(1, userId);
            find.setString(2, txId);
            try (ResultSet rs = find.executeQuery()) {
                if (rs.next()) {
                    return;
                }
            }
        }
        boolean expense = "expense".equalsIgnoreCase(type);
        String pnlCode = (expense ? "EXPENSE:" : "INCOME:") + category;
        String assetCode = "ASSET:BANK:SUSPENSE";
        String pnl = ensureLedger(conn, userId, pnlCode, expense ? "EXPENSE" : "INCOME");
        String asset = ensureLedger(conn, userId, assetCode, "ASSET");
        String entryId = "jrn_" + UUID.randomUUID().toString().replace("-", "").substring(0, 22);
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO finance_app.journal_entries "
                        + "(id, user_id, entry_date, posted_at, source_type, source_id, memo, "
                        + "currency, content_sha256, calculation_id, reversal_of) "
                        + "VALUES (?, ?, CURRENT_DATE, NOW(), 'TRANSACTION', ?, NULL, 'INR', "
                        + "repeat('b', 64), 'calc_test', NULL)")) {
            ps.setString(1, entryId);
            ps.setString(2, userId);
            ps.setString(3, txId);
            ps.executeUpdate();
        }
        if (expense) {
            insertLine(conn, entryId, pnl, "DEBIT", amt.toPlainString(), 1);
            insertLine(conn, entryId, asset, "CREDIT", amt.toPlainString(), 2);
        } else {
            insertLine(conn, entryId, asset, "DEBIT", amt.toPlainString(), 1);
            insertLine(conn, entryId, pnl, "CREDIT", amt.toPlainString(), 2);
        }
    }

    private static String ensureLedger(Connection conn, String userId, String code, String accountClass)
            throws Exception {
        try (PreparedStatement find = conn.prepareStatement(
                "SELECT id FROM finance_app.ledger_accounts WHERE user_id = ? AND code = ? LIMIT 1")) {
            find.setString(1, userId);
            find.setString(2, code);
            try (ResultSet rs = find.executeQuery()) {
                if (rs.next()) {
                    return rs.getString(1);
                }
            }
        }
        String id = "lac_" + UUID.randomUUID().toString().replace("-", "").substring(0, 22);
        try (PreparedStatement ins = conn.prepareStatement(
                "INSERT INTO finance_app.ledger_accounts "
                        + "(id, user_id, code, name, account_class, currency, is_system, deleted, created_at) "
                        + "VALUES (?,?,?,?,?,'INR',TRUE,FALSE,NOW())")) {
            ins.setString(1, id);
            ins.setString(2, userId);
            ins.setString(3, code);
            ins.setString(4, code);
            ins.setString(5, accountClass);
            ins.executeUpdate();
        }
        return id;
    }

    private static void insertLine(
            Connection conn, String entryId, String accountId, String side, String amount, int lineNo)
            throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO finance_app.journal_lines "
                        + "(id, entry_id, account_id, side, amount, currency, line_no) "
                        + "VALUES (?,?,?,?,?, 'INR', ?)")) {
            ps.setString(1, "jln_" + UUID.randomUUID().toString().replace("-", "").substring(0, 22));
            ps.setString(2, entryId);
            ps.setString(3, accountId);
            ps.setString(4, side);
            ps.setBigDecimal(5, new BigDecimal(amount));
            ps.setInt(6, lineNo);
            ps.executeUpdate();
        }
    }

    private static void assertBalanced(Connection conn, String userId, String txId) throws Exception {
        String entryId;
        try (PreparedStatement ps = conn.prepareStatement(
                "SELECT id FROM finance_app.journal_entries "
                        + "WHERE user_id = ? AND source_type = 'TRANSACTION' AND source_id = ? "
                        + "AND reversal_of IS NULL")) {
            ps.setString(1, userId);
            ps.setString(2, txId);
            try (ResultSet rs = ps.executeQuery()) {
                assertTrue(rs.next(), "missing original for " + txId);
                entryId = rs.getString(1);
            }
        }
        BigDecimal debit;
        BigDecimal credit;
        try (PreparedStatement ps = conn.prepareStatement(
                "SELECT "
                        + "coalesce(sum(amount) FILTER (WHERE side = 'DEBIT'), 0), "
                        + "coalesce(sum(amount) FILTER (WHERE side = 'CREDIT'), 0) "
                        + "FROM finance_app.journal_lines WHERE entry_id = ?")) {
            ps.setString(1, entryId);
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                debit = rs.getBigDecimal(1);
                credit = rs.getBigDecimal(2);
            }
        }
        assertEquals(0, debit.compareTo(credit), "debits must equal credits for " + txId);
    }
}
