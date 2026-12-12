package com.financetracker.mcp;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Field allowlist copied from server/routes/finance.ts MCP_ALLOWED_FIELDS. */
public final class McpAllowlist {

    private static final Map<String, Set<String>> ALLOWED = Map.ofEntries(
            Map.entry("create_transaction", Set.of(
                    "merchant", "amount", "currency", "date", "category", "type", "account", "description")),
            Map.entry("create_budget", Set.of(
                    "category", "limit", "currency", "periodType", "periodStart", "periodEnd")),
            Map.entry("create_savings_goal", Set.of("name", "target", "deadline", "currency")),
            Map.entry("update_budget", Set.of("limit", "periodType", "periodStart", "periodEnd")),
            Map.entry("get_transactions", Set.of()),
            Map.entry("get_accounts", Set.of()),
            Map.entry("get_budgets", Set.of()),
            Map.entry("get_savings_goals", Set.of()),
            Map.entry("get_investments", Set.of()),
            Map.entry("get_loans", Set.of())
    );

    private McpAllowlist() {}

    public static Map<String, Object> pickAllowed(String toolName, Map<String, Object> args) {
        Set<String> allowed = ALLOWED.getOrDefault(toolName, Set.of());
        Map<String, Object> out = new LinkedHashMap<>();
        if (args == null) {
            return out;
        }
        for (String key : allowed) {
            if (args.containsKey(key)) {
                out.put(key, args.get(key));
            }
        }
        return out;
    }

    public static List<String> allowedKeys(String toolName) {
        return List.copyOf(ALLOWED.getOrDefault(toolName, Set.of()));
    }
}
