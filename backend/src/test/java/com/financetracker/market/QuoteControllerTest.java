package com.financetracker.market;

import org.junit.jupiter.api.Test;
import org.springframework.core.env.Environment;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class QuoteControllerTest {

    @Test
    void productionWithoutKeyReturns503() {
        MockEnvironment env = new MockEnvironment();
        env.setActiveProfiles("prod");
        QuoteController controller = new QuoteController("", env);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> controller.quote("RELIANCE", "user-1"));
        assertEquals(503, ex.getStatusCode().value());
        assertEquals("Market data is not configured", ex.getReason());
    }

    @Test
    void devMockReturnsScale4StringPrice() {
        MockEnvironment env = new MockEnvironment();
        env.setActiveProfiles("dev");
        QuoteController controller = new QuoteController("", env);
        Map<String, Object> quote = controller.quote("RELIANCE", "user-1");
        assertEquals("RELIANCE", quote.get("symbol"));
        assertEquals("2921.4500", quote.get("price"));
        assertEquals("INR", quote.get("currency"));
    }
}
