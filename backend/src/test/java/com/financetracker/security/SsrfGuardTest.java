package com.financetracker.security;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SsrfGuardTest {

    @Test
    void allowsNvidiaHttps() {
        assertTrue(SsrfGuard.allow("https://integrate.api.nvidia.com/v1/models"));
    }

    @Test
    void allowsAlphaVantageHttps() {
        assertTrue(SsrfGuard.allow("https://www.alphavantage.co/query"));
    }

    @Test
    void rejectsHttp() {
        assertFalse(SsrfGuard.allow("http://integrate.api.nvidia.com/v1/models"));
    }

    @Test
    void rejectsUserinfo() {
        assertFalse(SsrfGuard.allow("https://user:pass@integrate.api.nvidia.com/v1/models"));
    }

    @Test
    void rejectsIpLiteral() {
        assertFalse(SsrfGuard.allow("https://127.0.0.1/v1"));
        assertFalse(SsrfGuard.allow("https://[::1]/v1"));
    }

    @Test
    void rejectsLookalikeHost() {
        assertFalse(SsrfGuard.allow("https://integrate.api.nvidia.com.evil.com/v1/models"));
    }
}
