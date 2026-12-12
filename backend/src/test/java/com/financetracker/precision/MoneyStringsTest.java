package com.financetracker.precision;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.financetracker.config.MoneyJacksonConfig;
import com.financetracker.money.MoneyFormatException;
import com.financetracker.money.MoneyStrings;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MoneyStringsTest {

    @Test
    void halfEvenRoundsTheKeptDigit() {
        assertEquals("1.0000", new BigDecimal("1.00005").setScale(4, RoundingMode.HALF_EVEN).toPlainString());
        assertEquals("1.0002", new BigDecimal("1.00015").setScale(4, RoundingMode.HALF_EVEN).toPlainString());
        assertEquals("1.0000", MoneyStrings.plain(new BigDecimal("1.00005"), 4));
        assertEquals("1.0002", MoneyStrings.plain(new BigDecimal("1.00015"), 4));
    }

    @Test
    void plainStringNeverUsesExponentNotation() {
        String plain = MoneyStrings.plain(new BigDecimal("1E+2"), 4);
        assertEquals("100.0000", plain);
        assertFalse(plain.contains("E"));
        assertFalse(plain.contains("e"));
        assertNull(MoneyStrings.plain(null, 4));
    }

    @Test
    void quantityScaleAboveSixAbortsAndTrailingZerosDoNot() {
        assertTrue(MoneyStrings.quantityScaleExceeds(new BigDecimal("1.1234567")));
        assertFalse(MoneyStrings.quantityScaleExceeds(new BigDecimal("1.123456")));
        assertFalse(MoneyStrings.quantityScaleExceeds(new BigDecimal("1.50000000")));
    }

    @Test
    void overflowPastNumeric18Scale4IsRejected() {
        MoneyFormatException ex = assertThrows(MoneyFormatException.class, () ->
            MoneyStrings.fit(new BigDecimal("100000000000000"), 4, 14, MoneyJacksonConfig.MONEY_OVERFLOW));
        assertEquals(MoneyJacksonConfig.MONEY_OVERFLOW, ex.getMessage());
    }

    @Test
    void v15SqlRaisesWhenQuantityScaleExceedsSixAndDoesNotTouchConfidence() throws Exception {
        String sql;
        try (InputStream in = getClass().getClassLoader()
            .getResourceAsStream("db/migration/V15__numeric_precision_and_extensions.sql")) {
            assertTrue(in != null);
            sql = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
        assertTrue(sql.contains("RAISE EXCEPTION 'V15 abort: investments.quantity scale > 6"));
        assertTrue(sql.contains("scale(trim_scale(i.quantity)) > 6"));
        assertTrue(sql.contains("V15 checksum failed"));
        assertTrue(sql.contains("CREATE EXTENSION IF NOT EXISTS vector"));
        assertFalse(sql.toLowerCase().contains("confidence"));
        assertFalse(sql.toLowerCase().contains("journal"));
    }

    @Test
    void jacksonWritesMoneyAsAStringAndReadsANumericToken() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        MoneyBox box = new MoneyBox();
        box.amount = new BigDecimal("1500.5");
        assertEquals("{\"amount\":\"1500.5000\"}", mapper.writeValueAsString(box));

        MoneyBox read = mapper.readValue("{\"amount\":0.10}", MoneyBox.class);
        assertEquals(new BigDecimal("0.1000"), read.amount);

        MoneyBox fromString = mapper.readValue("{\"amount\":\"1.00005\"}", MoneyBox.class);
        assertEquals(new BigDecimal("1.0000"), fromString.amount);

        JsonMappingException bad = assertThrows(JsonMappingException.class, () ->
            mapper.readValue("{\"amount\":true}", MoneyBox.class));
        assertTrue(containsMessage(bad, MoneyJacksonConfig.MONEY_TOKEN));

        JsonMappingException object = assertThrows(JsonMappingException.class, () ->
            mapper.readValue("{\"amount\":{}}", MoneyBox.class));
        assertTrue(containsMessage(object, MoneyJacksonConfig.MONEY_TOKEN));
    }

    private static boolean containsMessage(Throwable ex, String expected) {
        Throwable cur = ex;
        while (cur != null) {
            if (cur.getMessage() != null && cur.getMessage().contains(expected)) {
                return true;
            }
            cur = cur.getCause();
        }
        return false;
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    static class MoneyBox {
        @JsonSerialize(using = MoneyJacksonConfig.MoneySerializer.class)
        @JsonDeserialize(using = MoneyJacksonConfig.MoneyDeserializer.class)
        public BigDecimal amount;
    }
}
