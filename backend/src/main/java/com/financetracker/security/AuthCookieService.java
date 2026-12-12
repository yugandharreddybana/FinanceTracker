package com.financetracker.security;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.util.Base64;

@Service
public class AuthCookieService {

    public static final String AUTH_COOKIE = "auth_token";
    public static final String REFRESH_COOKIE = "refresh_token";
    public static final String CSRF_COOKIE = "csrf_token";

    private final boolean production;
    private final SecureRandom random = new SecureRandom();

    public AuthCookieService(@Value("${spring.profiles.active:dev}") String profiles) {
        this.production = profiles != null && profiles.contains("prod");
    }

    public void setSessionCookies(
            HttpServletResponse response,
            String accessJwt,
            String refreshRaw,
            String csrfToken) {
        // Production: SameSite=None; Secure. Localhost: SameSite=Lax.
        String sameSite = production ? "None" : "Lax";
        boolean secure = production;

        response.addHeader("Set-Cookie", ResponseCookie.from(AUTH_COOKIE, accessJwt)
                .httpOnly(true)
                .secure(secure)
                .path("/")
                .maxAge(JwtTokenService.ACCESS_TTL_SECONDS)
                .sameSite(sameSite)
                .build()
                .toString());

        response.addHeader("Set-Cookie", ResponseCookie.from(REFRESH_COOKIE, refreshRaw)
                .httpOnly(true)
                .secure(secure)
                .path("/")
                .maxAge(7 * 24 * 60 * 60)
                .sameSite(sameSite)
                .build()
                .toString());

        // CSRF cookie must be readable by JS (not HttpOnly).
        response.addHeader("Set-Cookie", ResponseCookie.from(CSRF_COOKIE, csrfToken)
                .httpOnly(false)
                .secure(secure)
                .path("/")
                .maxAge(7 * 24 * 60 * 60)
                .sameSite(sameSite)
                .build()
                .toString());
    }

    public void clearSessionCookies(HttpServletResponse response) {
        String sameSite = production ? "None" : "Lax";
        boolean secure = production;
        for (String name : new String[]{AUTH_COOKIE, REFRESH_COOKIE, CSRF_COOKIE}) {
            boolean httpOnly = !CSRF_COOKIE.equals(name);
            response.addHeader("Set-Cookie", ResponseCookie.from(name, "")
                    .httpOnly(httpOnly)
                    .secure(secure)
                    .path("/")
                    .maxAge(0)
                    .sameSite(sameSite)
                    .build()
                    .toString());
        }
    }

    public String newCsrfToken() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public static String readCookie(jakarta.servlet.http.HttpServletRequest request, String name) {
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
}
