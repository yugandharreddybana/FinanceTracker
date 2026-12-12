package com.financetracker.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

/** HS256 access tokens compatible with {@link com.financetracker.config.JwtAuthenticationFilter}. */
@Service
public class JwtTokenService {

    public static final int ACCESS_TTL_SECONDS = 900;

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final String jwtSecret;

    public JwtTokenService(@Value("${jwt.secret}") String jwtSecret) {
        this.jwtSecret = jwtSecret;
    }

    public String createAccessToken(String userId, String email, String name) {
        try {
            long now = System.currentTimeMillis() / 1000L;
            Map<String, Object> header = Map.of("alg", "HS256", "typ", "JWT");
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("uid", userId);
            payload.put("email", email);
            payload.put("name", name == null ? "" : name);
            payload.put("iat", now);
            payload.put("nbf", now);
            payload.put("exp", now + ACCESS_TTL_SECONDS);
            payload.put("lastActivityAt", now);
            payload.put("iss", "finance-tracker-auth");
            payload.put("aud", "finance-tracker-api");

            String h = base64Url(MAPPER.writeValueAsBytes(header));
            String p = base64Url(MAPPER.writeValueAsBytes(payload));
            String signingInput = h + "." + p;
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(jwtSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String sig = base64Url(mac.doFinal(signingInput.getBytes(StandardCharsets.UTF_8)));
            return signingInput + "." + sig;
        } catch (Exception e) {
            throw new IllegalStateException("Failed to sign access token", e);
        }
    }

    private static String base64Url(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
