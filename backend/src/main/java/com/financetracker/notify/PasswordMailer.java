package com.financetracker.notify;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;

import java.util.List;
import java.util.Map;

@Service
public class PasswordMailer {

    private static final Logger log = LoggerFactory.getLogger(PasswordMailer.class);

    private final String apiKey;
    private final String emailFrom;
    private final WebClient webClient;

    public PasswordMailer(
            @Value("${SENDGRID_API_KEY:}") String apiKey,
            @Value("${EMAIL_FROM:}") String emailFrom) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.emailFrom = emailFrom == null ? "" : emailFrom.trim();
        this.webClient = WebClient.builder().baseUrl("https://api.sendgrid.com").build();
    }

    public boolean configured() {
        return !apiKey.isBlank() && !emailFrom.isBlank();
    }

    public void sendPasswordReset(String toEmail, String otp, String resetLink) {
        if (!configured()) {
            return;
        }
        try {
            Map<String, Object> body = Map.of(
                    "personalizations", List.of(Map.of("to", List.of(Map.of("email", toEmail)))),
                    "from", Map.of("email", emailFrom),
                    "subject", "Reset your FinanceTracker password",
                    "content", List.of(Map.of(
                            "type", "text/plain",
                            "value", "Your reset code is " + otp + ". Or open: " + resetLink
                    ))
            );
            webClient.post()
                    .uri("/v3/mail/send")
                    .contentType(MediaType.APPLICATION_JSON)
                    .header("Authorization", "Bearer " + apiKey)
                    .bodyValue(body)
                    .retrieve()
                    .toBodilessEntity()
                    .block();
        } catch (Exception ex) {
            // Phase2.010: swallow provider errors to avoid account-existence differentials
            log.error("[mail] password reset email failed");
        }
    }
}
