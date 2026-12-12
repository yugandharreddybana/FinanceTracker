package com.financetracker.mcp;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class McpAllowlistTest {

    @Test
    void updateBudgetDropsSpent() {
        Map<String, Object> filtered = McpAllowlist.pickAllowed(
                "update_budget",
                Map.of("limit", "100.0000", "spent", "50.0000", "periodType", "Monthly")
        );
        assertEquals("100.0000", filtered.get("limit"));
        assertEquals("Monthly", filtered.get("periodType"));
        assertFalse(filtered.containsKey("spent"));
    }
}
