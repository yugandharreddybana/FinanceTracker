package com.financetracker.money;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Rewrites loans.payments and recurring_payments.history money tokens to scale-4
 * strings once per database, after Flyway V15. Recorded as version V15-json.
 */
@Component
public class V15JsonMoneyRewriter implements ApplicationRunner {
    private static final String[] LOAN_FIELDS = {"amount", "principal", "interest"};
    private static final String[] HISTORY_FIELDS = {"amount"};

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper mapper;

    public V15JsonMoneyRewriter(JdbcTemplate jdbc, PlatformTransactionManager transactions) {
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(transactions);
        this.mapper = new ObjectMapper()
            .enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
            .setNodeFactory(JsonNodeFactory.withExactBigDecimals(true));
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!isPostgres()) {
            return;
        }
        tx.executeWithoutResult(status -> rewrite());
    }

    private boolean isPostgres() {
        Boolean postgres = jdbc.execute((ConnectionCallback<Boolean>) con ->
            con.getMetaData().getDatabaseProductName().toLowerCase(Locale.ROOT).contains("postgresql"));
        return Boolean.TRUE.equals(postgres);
    }

    private void rewrite() {
        Integer existing;
        try {
            existing = jdbc.queryForObject(
                "SELECT count(*) FROM finance_app.migration_reports WHERE version = 'V15-json'",
                Integer.class);
        } catch (RuntimeException ex) {
            if (isMissingRelation(ex)) {
                return;
            }
            throw ex;
        }
        if (existing != null && existing > 0) {
            return;
        }

        int loans = rewriteTable("loans", "payments", LOAN_FIELDS);
        int recurring = rewriteTable("recurring_payments", "history", HISTORY_FIELDS);
        String report = "{\"loans\":" + loans + ",\"recurring\":" + recurring + "}";
        jdbc.update(
            "INSERT INTO finance_app.migration_reports (id, version, report) VALUES ('V15-json', 'V15-json', CAST(? AS jsonb))",
            report);
    }

    private int rewriteTable(String table, String column, String[] fields) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT id, " + column + "::text AS payload FROM finance_app." + table
                + " WHERE " + column + " IS NOT NULL FOR UPDATE");
        int changed = 0;
        for (Map<String, Object> row : rows) {
            String id = String.valueOf(row.get("id"));
            Object payload = row.get("payload");
            if (payload == null) {
                continue;
            }
            String rewritten = rewriteArray(payload.toString(), fields, table + ":" + id);
            if (!rewritten.equals(payload.toString())) {
                jdbc.update(
                    "UPDATE finance_app." + table + " SET " + column + " = CAST(? AS jsonb) WHERE id = ?",
                    rewritten,
                    id);
                changed++;
            }
        }
        return changed;
    }

    private String rewriteArray(String json, String[] fields, String rowId) {
        final JsonNode root;
        try {
            root = mapper.readTree(json);
        } catch (Exception ex) {
            throw new IllegalStateException("V15 abort: invalid JSON at " + rowId, ex);
        }
        if (!root.isArray()) {
            throw new IllegalStateException("V15 abort: expected JSON array at " + rowId);
        }
        for (JsonNode element : root) {
            if (!element.isObject()) {
                throw new IllegalStateException("V15 abort: expected object element at " + rowId);
            }
            ObjectNode object = (ObjectNode) element;
            for (String field : fields) {
                JsonNode token = object.get(field);
                if (token == null || token.isNull()) {
                    continue;
                }
                BigDecimal value = readMoney(token, rowId + "." + field);
                object.put(field, MoneyStrings.plain(value, 4));
            }
        }
        try {
            return mapper.writeValueAsString(root);
        } catch (Exception ex) {
            throw new IllegalStateException("V15 abort: could not write JSON at " + rowId, ex);
        }
    }

    private static BigDecimal readMoney(JsonNode token, String where) {
        try {
            if (token.isTextual()) {
                String text = token.asText().trim();
                if (text.isEmpty() || isNonFinite(text)) {
                    throw new IllegalStateException("V15 abort: non-finite money at " + where);
                }
                return new BigDecimal(text);
            }
            if (token.isNumber()) {
                return token.decimalValue();
            }
        } catch (NumberFormatException ex) {
            throw new IllegalStateException("V15 abort: bad money at " + where, ex);
        }
        throw new IllegalStateException("V15 abort: money token must be a string or number at " + where);
    }

    private static boolean isNonFinite(String text) {
        return "NaN".equalsIgnoreCase(text)
            || "Infinity".equalsIgnoreCase(text)
            || "+Infinity".equalsIgnoreCase(text)
            || "-Infinity".equalsIgnoreCase(text);
    }

    private static boolean isMissingRelation(Throwable ex) {
        Throwable cur = ex;
        while (cur != null) {
            String message = cur.getMessage();
            if (message != null && (message.contains("migration_reports") || message.contains("does not exist"))) {
                return true;
            }
            cur = cur.getCause();
        }
        return false;
    }
}
