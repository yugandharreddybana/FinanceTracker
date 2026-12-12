package com.financetracker.security;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class CsrfCookieFilterTest {

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new ProbeController())
                .addFilters(new CsrfCookieFilter())
                .build();
    }

    @Test
    void authCookieWithoutCsrfHeaderReturns403() throws Exception {
        mockMvc.perform(post("/probe")
                        .cookie(new Cookie(CsrfCookieFilter.AUTH_COOKIE, "access-jwt"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value("CSRF token missing or invalid"));
    }

    @Test
    void matchingCsrfHeaderIsNot403() throws Exception {
        mockMvc.perform(post("/probe")
                        .cookie(
                                new Cookie(CsrfCookieFilter.AUTH_COOKIE, "access-jwt"),
                                new Cookie(CsrfCookieFilter.CSRF_COOKIE, "csrf-abc"))
                        .header(CsrfCookieFilter.CSRF_HEADER, "csrf-abc")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ok").value(true));
    }

    @Test
    void bearerWithoutAuthCookieSkipsCsrf() throws Exception {
        mockMvc.perform(post("/probe")
                        .header("Authorization", "Bearer server-to-server")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk());
    }

    @RestController
    static class ProbeController {
        @PostMapping("/probe")
        Map<String, Boolean> probe() {
            return Map.of("ok", true);
        }
    }
}
