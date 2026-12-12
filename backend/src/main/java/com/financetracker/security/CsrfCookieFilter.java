package com.financetracker.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Stateless double-submit CSRF: cookie {@code csrf_token} (readable by JS) must match
 * header {@code X-CSRF-Token}. Enforced on mutating methods when an auth cookie is present.
 */
@Component
public class CsrfCookieFilter extends OncePerRequestFilter {

    public static final String CSRF_COOKIE = "csrf_token";
    public static final String AUTH_COOKIE = "auth_token";
    public static final String CSRF_HEADER = "X-CSRF-Token";

    private static final Set<String> MUTATING = Set.of("POST", "PUT", "PATCH", "DELETE");
    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String method = request.getMethod() == null ? "" : request.getMethod().toUpperCase(Locale.ROOT);
        if (!MUTATING.contains(method)) {
            chain.doFilter(request, response);
            return;
        }

        String path = request.getRequestURI() == null ? "" : request.getRequestURI();
        // Stripe webhooks have no browser CSRF cookie; signature verification is the auth.
        if (path.endsWith("/api/billing/webhook")) {
            chain.doFilter(request, response);
            return;
        }

        boolean hasAuthCookie = cookieValue(request, AUTH_COOKIE) != null;
        boolean hasBearer = hasBearerAuthorization(request);

        // Bearer-only clients (no browser cookie session) skip CSRF.
        if (hasBearer && !hasAuthCookie) {
            chain.doFilter(request, response);
            return;
        }

        if (!hasAuthCookie) {
            chain.doFilter(request, response);
            return;
        }

        String cookieToken = cookieValue(request, CSRF_COOKIE);
        String headerToken = request.getHeader(CSRF_HEADER);
        if (cookieToken == null || headerToken == null || !constantTimeEquals(cookieToken, headerToken)) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            MAPPER.writeValue(response.getWriter(), Map.of("error", "CSRF token missing or invalid"));
            return;
        }

        chain.doFilter(request, response);
    }

    private static boolean hasBearerAuthorization(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        return header != null && header.regionMatches(true, 0, "Bearer ", 0, 7);
    }

    private static String cookieValue(HttpServletRequest request, String name) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (name.equals(cookie.getName())) {
                String value = cookie.getValue();
                return (value == null || value.isBlank()) ? null : value;
            }
        }
        return null;
    }

    private static boolean constantTimeEquals(String a, String b) {
        byte[] left = a.getBytes(StandardCharsets.UTF_8);
        byte[] right = b.getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(left, right);
    }
}
