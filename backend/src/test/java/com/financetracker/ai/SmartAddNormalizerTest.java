package com.financetracker.ai;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.*;

class SmartAddNormalizerTest {

    @Test
    void normalizeCurrencyCode_recognizesEuroAndIso() {
        assertEquals(Optional.of("EUR"), SmartAddNormalizer.normalizeCurrencyCode("€"));
        assertEquals(Optional.of("EUR"), SmartAddNormalizer.normalizeCurrencyCode("euros"));
        assertEquals(Optional.of("INR"), SmartAddNormalizer.normalizeCurrencyCode("inr"));
        assertTrue(SmartAddNormalizer.normalizeCurrencyCode("").isEmpty());
        assertTrue(SmartAddNormalizer.normalizeCurrencyCode(12).isEmpty());
    }

    @Test
    void moneyScale4_isHalfEvenString() {
        assertEquals("0.0000", SmartAddNormalizer.moneyScale4(null));
        assertEquals("1.2500", SmartAddNormalizer.moneyScale4("1.25"));
        assertEquals("0.1000", SmartAddNormalizer.moneyScale4("0.1"));
    }

    @Test
    void property_threeLetterCodesMatchAcceptReject() {
        Random random = new Random(7210);
        for (int i = 0; i < 20; i++) {
            char a = (char) ('A' + random.nextInt(26));
            char b = (char) ('A' + random.nextInt(26));
            char c = (char) ('A' + random.nextInt(26));
            String code = "" + a + b + c;
            assertEquals(Optional.of(code), SmartAddNormalizer.normalizeCurrencyCode(code.toLowerCase()));
        }
    }
}
