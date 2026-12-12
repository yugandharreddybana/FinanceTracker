package com.financetracker.migration;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Connection;
import java.sql.Date;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
/**
 * Backfill one balanced TRANSACTION journal entry per historical transaction.
 * Version 16.1 so DDL (V16 SQL) applies first; Flyway still rolls this step back on failure.
 */
public class V16_1__JournalBackfill extends BaseJavaMigration {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final BigDecimal ZERO = BigDecimal.ZERO.setScale(4, RoundingMode.HALF_EVEN);

    @Override
    public void migrate(Context context) throws Exception {
        Connection conn = context.getConnection();
        List<Map<String, Object>> skips = new ArrayList<>();
        int posted = 0;

        try (Statement st = conn.createStatement();
             ResultSet rs = st.executeQuery(
                     "SELECT id, user_id, account, amount, type, category, currency, "
                             + "transaction_date, date, merchant "
                             + "FROM finance_app.transactions")) {
            while (rs.next()) {
                String txId = rs.getString("id");
                String userId = rs.getString("user_id");
                BigDecimal rawAmount = rs.getBigDecimal("amount");
                if (rawAmount == null || rawAmount.compareTo(BigDecimal.ZERO) == 0) {
                    skips.add(skip(txId, "zero_or_null_amount"));
                    continue;
                }
                BigDecimal amt = rawAmount.abs().setScale(4, RoundingMode.HALF_EVEN);
                if (amt.compareTo(ZERO) == 0) {
                    skips.add(skip(txId, "zero_after_scale"));
                    continue;
                }

                String type = rs.getString("type");
                boolean expense = type != null && "expense".equalsIgnoreCase(type.trim());
                boolean income = type != null && "income".equalsIgnoreCase(type.trim());
                if (!expense && !income) {
                    skips.add(skip(txId, "unsupported_type:" + type));
                    continue;
                }

                LocalDate entryDate = resolveEntryDate(rs);
                if (entryDate == null) {
                    skips.add(skip(txId, "unparseable_date"));
                    continue;
                }

                if (alreadyPosted(conn, userId, txId)) {
                    continue;
                }

                String currency = normalizeCurrency(rs.getString("currency"));
                String bankKey = resolveBankKey(conn, userId, rs.getString("account"));
                String categoryKey = blankToUncategorized(rs.getString("category"));
                String assetCode = "ASSET:BANK:" + bankKey;
                String pnlCode = expense ? "EXPENSE:" + categoryKey : "INCOME:" + categoryKey;

                String assetId = ensureLedger(conn, userId, assetCode, "ASSET",
                        "SUSPENSE".equals(bankKey) ? "Cash suspense" : "Bank " + bankKey,
                        currency,
                        "SUSPENSE".equals(bankKey) ? null : "BANK_ACCOUNT",
                        "SUSPENSE".equals(bankKey) ? null : bankKey);
                String pnlId = ensureLedger(conn, userId, pnlCode, expense ? "EXPENSE" : "INCOME",
                        (expense ? "Expense " : "Income ") + categoryKey, currency, null, null);

                String debitCode;
                String creditCode;
                String debitAccountId;
                String creditAccountId;
                if (expense) {
                    debitCode = pnlCode;
                    creditCode = assetCode;
                    debitAccountId = pnlId;
                    creditAccountId = assetId;
                } else {
                    debitCode = assetCode;
                    creditCode = pnlCode;
                    debitAccountId = assetId;
                    creditAccountId = pnlId;
                }

                String contentSha = contentSha(
                        userId, txId, entryDate, currency, debitCode, creditCode, amt);
                String calcId = insertCalc(conn, userId, contentSha, amt);
                String entryId = nextId("jrn_");
                insertEntry(conn, entryId, userId, entryDate, txId, rs.getString("merchant"),
                        currency, contentSha, calcId);
                insertLine(conn, entryId, debitAccountId, "DEBIT", amt, currency, 1);
                insertLine(conn, entryId, creditAccountId, "CREDIT", amt, currency, 2);
                posted++;
            }
        }

        int expected;
        try (Statement st = conn.createStatement();
             ResultSet countRs = st.executeQuery(
                     "SELECT count(*) FROM finance_app.journal_entries "
                             + "WHERE source_type = 'TRANSACTION' AND reversal_of IS NULL")) {
            countRs.next();
            expected = countRs.getInt(1);
        }
        // posted is this run; expected is total originals. Re-runs skip existing, so compare
        // eligible (non-skipped) count from a fresh scan of skip reasons is awkward —
        // instead verify every non-skipped eligible tx has an original.
        int missing = countMissingOriginals(conn);
        if (missing != 0) {
            throw new IllegalStateException(
                    "V16.1 backfill mismatch: " + missing + " eligible transactions lack an original entry"
                            + " (posted_this_run=" + posted + ", originals=" + expected + ")");
        }

        writeReport(conn, posted, skips);
    }

    private static int countMissingOriginals(Connection conn) throws Exception {
        String sql = """
            SELECT count(*) FROM finance_app.transactions t
            WHERE t.amount IS NOT NULL
              AND abs(t.amount) > 0
              AND lower(coalesce(t.type, '')) IN ('expense', 'income')
              AND coalesce(t.transaction_date, CASE
                    WHEN t.date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN t.date::date
                    ELSE NULL END) IS NOT NULL
              AND NOT EXISTS (
                SELECT 1 FROM finance_app.journal_entries j
                WHERE j.user_id = t.user_id
                  AND j.source_type = 'TRANSACTION'
                  AND j.source_id = t.id
                  AND j.reversal_of IS NULL
              )
            """;
        try (Statement st = conn.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            rs.next();
            return rs.getInt(1);
        }
    }

    private static boolean alreadyPosted(Connection conn, String userId, String txId) throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "SELECT 1 FROM finance_app.journal_entries "
                        + "WHERE user_id = ? AND source_type = 'TRANSACTION' AND source_id = ? "
                        + "AND reversal_of IS NULL LIMIT 1")) {
            ps.setString(1, userId);
            ps.setString(2, txId);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private static String resolveBankKey(Connection conn, String userId, String account) throws Exception {
        if (account == null || account.isBlank()) {
            return "SUSPENSE";
        }
        try (PreparedStatement ps = conn.prepareStatement(
                "SELECT 1 FROM finance_app.bank_accounts WHERE id = ? AND user_id = ? LIMIT 1")) {
            ps.setString(1, account);
            ps.setString(2, userId);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    return account;
                }
            }
        }
        return "SUSPENSE";
    }

    private static String ensureLedger(
            Connection conn,
            String userId,
            String code,
            String accountClass,
            String name,
            String currency,
            String linkedType,
            String linkedId) throws Exception {
        String safeCode = truncate(code, 64);
        try (PreparedStatement find = conn.prepareStatement(
                "SELECT id FROM finance_app.ledger_accounts "
                        + "WHERE user_id = ? AND code = ? AND deleted = FALSE LIMIT 1")) {
            find.setString(1, userId);
            find.setString(2, safeCode);
            try (ResultSet rs = find.executeQuery()) {
                if (rs.next()) {
                    return rs.getString(1);
                }
            }
        }
        String id = nextId("lac_");
        try (PreparedStatement ins = conn.prepareStatement(
                "INSERT INTO finance_app.ledger_accounts "
                        + "(id, user_id, code, name, account_class, currency, "
                        + "linked_entity_type, linked_entity_id, is_system, deleted, created_at) "
                        + "VALUES (?,?,?,?,?,?,?,?,TRUE,FALSE,?)")) {
            ins.setString(1, id);
            ins.setString(2, userId);
            ins.setString(3, safeCode);
            ins.setString(4, truncate(name, 255));
            ins.setString(5, accountClass);
            ins.setString(6, currency);
            if (linkedType == null) {
                ins.setNull(7, Types.VARCHAR);
            } else {
                ins.setString(7, linkedType);
            }
            if (linkedId == null) {
                ins.setNull(8, Types.VARCHAR);
            } else {
                ins.setString(8, linkedId);
            }
            ins.setTimestamp(9, Timestamp.from(Instant.now()));
            ins.executeUpdate();
        }
        return id;
    }

    private static void insertEntry(
            Connection conn,
            String entryId,
            String userId,
            LocalDate entryDate,
            String txId,
            String memo,
            String currency,
            String contentSha,
            String calcId) throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO finance_app.journal_entries "
                        + "(id, user_id, entry_date, posted_at, source_type, source_id, memo, "
                        + "currency, content_sha256, calculation_id, reversal_of) "
                        + "VALUES (?,?,?,?, 'TRANSACTION', ?,?,?,?,?, NULL)")) {
            ps.setString(1, entryId);
            ps.setString(2, userId);
            ps.setDate(3, Date.valueOf(entryDate));
            ps.setTimestamp(4, Timestamp.from(Instant.now()));
            ps.setString(5, txId);
            ps.setString(6, memo);
            ps.setString(7, currency);
            ps.setString(8, contentSha);
            ps.setString(9, calcId);
            ps.executeUpdate();
        }
    }

    private static void insertLine(
            Connection conn,
            String entryId,
            String accountId,
            String side,
            BigDecimal amount,
            String currency,
            int lineNo) throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO finance_app.journal_lines "
                        + "(id, entry_id, account_id, side, amount, currency, line_no) "
                        + "VALUES (?,?,?,?,?,?,?)")) {
            ps.setString(1, nextId("jln_"));
            ps.setString(2, entryId);
            ps.setString(3, accountId);
            ps.setString(4, side);
            ps.setBigDecimal(5, amount);
            ps.setString(6, currency);
            ps.setInt(7, lineNo);
            ps.executeUpdate();
        }
    }

    private static String insertCalc(Connection conn, String userId, String inputsSha, BigDecimal amt)
            throws Exception {
        String day = LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE);
        String id = "calc_journal_post_" + day + "_" + hex8();
        String plain = amt.toPlainString();
        String json = "{\"debit\":\"" + plain + "\",\"credit\":\"" + plain
                + "\",\"formula\":\"journal_post_v1\"}";
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO finance_app.calculation_runs "
                        + "(id, user_id, domain, formula_version, inputs_sha256, result_json, created_at) "
                        + "VALUES (?,?, 'journal_post', 'journal_post_v1', ?, CAST(? AS jsonb), ?)")) {
            ps.setString(1, id);
            ps.setString(2, userId);
            ps.setString(3, inputsSha);
            ps.setString(4, json);
            ps.setTimestamp(5, Timestamp.from(Instant.now()));
            ps.executeUpdate();
        }
        return id;
    }

    private static void writeReport(Connection conn, int posted, List<Map<String, Object>> skips)
            throws Exception {
        StringBuilder json = new StringBuilder();
        json.append("{\"posted\":").append(posted)
                .append(",\"skipped\":").append(skips.size())
                .append(",\"skips\":[");
        for (int i = 0; i < skips.size(); i++) {
            Map<String, Object> s = skips.get(i);
            if (i > 0) {
                json.append(',');
            }
            json.append("{\"id\":\"").append(escape(String.valueOf(s.get("id"))))
                    .append("\",\"reason\":\"").append(escape(String.valueOf(s.get("reason"))))
                    .append("\"}");
        }
        json.append("]}");
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO finance_app.migration_reports (id, version, report) "
                        + "VALUES ('V16-backfill', 'V16', CAST(? AS jsonb)) "
                        + "ON CONFLICT (id) DO UPDATE SET report = EXCLUDED.report, created_at = NOW()")) {
            ps.setString(1, json.toString());
            ps.executeUpdate();
        }
    }

    private static Map<String, Object> skip(String id, String reason) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("reason", reason);
        return m;
    }

    private static LocalDate resolveEntryDate(ResultSet rs) throws Exception {
        Date td = rs.getDate("transaction_date");
        if (td != null) {
            return td.toLocalDate();
        }
        String legacy = rs.getString("date");
        if (legacy == null || legacy.isBlank()) {
            return null;
        }
        try {
            return LocalDate.parse(legacy.substring(0, Math.min(10, legacy.length())));
        } catch (Exception e) {
            return null;
        }
    }

    private static String normalizeCurrency(String currency) {
        if (currency != null && currency.trim().toUpperCase(Locale.ROOT).matches("^[A-Z]{3}$")) {
            return currency.trim().toUpperCase(Locale.ROOT);
        }
        return "INR";
    }

    private static String blankToUncategorized(String category) {
        if (category == null || category.isBlank()) {
            return "UNCATEGORIZED";
        }
        return category.trim();
    }

    private static String contentSha(
            String userId,
            String txId,
            LocalDate entryDate,
            String currency,
            String debitCode,
            String creditCode,
            BigDecimal amt) throws Exception {
        String plain = amt.toPlainString();
        String payload = "v1|" + userId + "|TRANSACTION|" + txId + "|" + entryDate + "|" + currency
                + "|1:DEBIT:" + debitCode + ":" + plain
                + "|2:CREDIT:" + creditCode + ":" + plain;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        return HexFormat.of().formatHex(md.digest(payload.getBytes(StandardCharsets.UTF_8)));
    }

    private static String nextId(String prefix) {
        byte[] bytes = new byte[16];
        RANDOM.nextBytes(bytes);
        String encoded = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        return prefix + (encoded.length() <= 22 ? encoded : encoded.substring(0, 22));
    }

    private static String hex8() {
        byte[] bytes = new byte[4];
        RANDOM.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max);
    }

    private static String escape(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
