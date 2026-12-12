package com.financetracker.billing;

import com.financetracker.model.PlanTier;
import com.financetracker.service.SubscriptionService;
import com.financetracker.util.Guards;
import com.stripe.Stripe;
import com.stripe.exception.SignatureVerificationException;
import com.stripe.model.Event;
import com.stripe.model.checkout.Session;
import com.stripe.net.Webhook;
import com.stripe.param.checkout.SessionCreateParams;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/billing")
@RequiredArgsConstructor
public class BillingController {

    private final SubscriptionService subscriptionService;
    private final Environment environment;

    @Value("${STRIPE_SECRET_KEY:}")
    private String stripeSecretKey;

    @Value("${STRIPE_WEBHOOK_SECRET:}")
    private String webhookSecret;

    @Value("${FRONTEND_URL:http://localhost:5174}")
    private String frontendUrl;

    @Value("${STRIPE_PRICE_PRO_EUR:${STRIPE_PRICE_PRO:}}")
    private String priceProEur;

    @Value("${STRIPE_PRICE_PRO_INR:}")
    private String priceProInr;

    @Value("${STRIPE_PRICE_ENTERPRISE_EUR:${STRIPE_PRICE_ENTERPRISE:}}")
    private String priceEnterpriseEur;

    @Value("${STRIPE_PRICE_ENTERPRISE_INR:}")
    private String priceEnterpriseInr;

    @PostConstruct
    void initStripe() {
        if (stripeSecretKey != null && !stripeSecretKey.isBlank()) {
            Stripe.apiKey = stripeSecretKey.trim();
        }
    }

    @GetMapping("/plans")
    public Map<String, Object> plans() {
        return Map.of(
                "tiers", List.of(
                        Map.of(
                                "id", "FREE",
                                "name", "Free",
                                "prices", Map.of("EUR", 0, "INR", 0),
                                "features", Map.of(
                                        "bankAccounts", 3,
                                        "budgets", 3,
                                        "savingsGoals", 3,
                                        "aiHelpsPerMonth", 5
                                )
                        ),
                        Map.of(
                                "id", "PRO",
                                "name", "Pro",
                                "prices", Map.of("EUR", 49, "INR", 4499),
                                "features", Map.of(
                                        "bankAccounts", 10,
                                        "budgets", 10,
                                        "savingsGoals", 10,
                                        "loans", 10,
                                        "recurring", 10,
                                        "investments", 10,
                                        "incomeSources", 10,
                                        "familyMembers", 3,
                                        "aiHelpsPerMonth", 100,
                                        "analytics", true
                                )
                        ),
                        Map.of(
                                "id", "ENTERPRISE",
                                "name", "Enterprise",
                                "prices", Map.of("EUR", 79, "INR", 7499),
                                "features", Map.of(
                                        "unlimited", true,
                                        "aiHelpsPerMonth", null,
                                        "analytics", true
                                )
                        )
                ),
                "currencies", List.of("EUR", "INR")
        );
    }

    @PostMapping("/checkout")
    public Map<String, Object> checkout(
            @RequestHeader("X-User-Id") String userId,
            @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        String tier = String.valueOf(body.getOrDefault("tier", "")).toUpperCase();
        String currency = String.valueOf(body.getOrDefault("currency", "EUR")).toUpperCase();
        if (!tier.equals("PRO") && !tier.equals("ENTERPRISE")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "tier must be PRO or ENTERPRISE");
        }
        if (!currency.equals("EUR") && !currency.equals("INR")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "currency must be EUR or INR");
        }

        if (stripeSecretKey == null || stripeSecretKey.isBlank()) {
            if (isProduction()) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Billing is not configured");
            }
            subscriptionService.syncFromStripe(
                    userId, PlanTier.fromString(tier), null, null, "dev_mock", null, currency);
            return Map.of(
                    "url", frontendBase() + "/app/settings?billing=success&dev=1",
                    "devMock", true
            );
        }

        String priceId = priceIdFor(tier, currency);
        if (priceId == null || priceId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "No Stripe price configured for " + tier + " " + currency);
        }
        try {
            SessionCreateParams params = SessionCreateParams.builder()
                    .setMode(SessionCreateParams.Mode.SUBSCRIPTION)
                    .setSuccessUrl(frontendBase() + "/app/settings?billing=success")
                    .setCancelUrl(frontendBase() + "/app/settings?billing=cancel")
                    .addLineItem(SessionCreateParams.LineItem.builder()
                            .setPrice(priceId)
                            .setQuantity(1L)
                            .build())
                    .putMetadata("userId", userId)
                    .putMetadata("planTier", tier)
                    .putMetadata("billingCurrency", currency)
                    .build();
            Session session = Session.create(params);
            return Map.of("url", session.getUrl());
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Checkout failed");
        }
    }

    @PostMapping("/portal")
    public Map<String, Object> portal(@RequestHeader("X-User-Id") String userId) {
        Guards.requireUser(userId);
        if (stripeSecretKey == null || stripeSecretKey.isBlank()) {
            if (isProduction()) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Billing is not configured");
            }
            return Map.of("url", frontendBase() + "/app/settings?billing=portal&dev=1", "devMock", true);
        }
        Map<String, String> ids = subscriptionService.getStripeIds(userId);
        String customerId = ids.get("stripeCustomerId");
        if (customerId == null || customerId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No Stripe customer on file");
        }
        try {
            com.stripe.param.billingportal.SessionCreateParams params =
                    com.stripe.param.billingportal.SessionCreateParams.builder()
                            .setCustomer(customerId)
                            .setReturnUrl(frontendBase() + "/app/settings")
                            .build();
            var session = com.stripe.model.billingportal.Session.create(params);
            return Map.of("url", session.getUrl());
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Portal failed");
        }
    }

    @PostMapping("/webhook")
    public ResponseEntity<Map<String, String>> webhook(
            @RequestBody String payload,
            @RequestHeader(value = "Stripe-Signature", required = false) String signature) {
        if (signature == null || signature.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Missing stripe-signature");
        }
        if (webhookSecret == null || webhookSecret.isBlank() || stripeSecretKey == null || stripeSecretKey.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Billing is not configured");
        }
        final Event event;
        try {
            event = Webhook.constructEvent(payload, signature, webhookSecret);
        } catch (SignatureVerificationException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid stripe-signature");
        }

        try {
            if ("checkout.session.completed".equals(event.getType())) {
                Session session = (Session) event.getDataObjectDeserializer()
                        .getObject()
                        .orElse(null);
                if (session != null && session.getMetadata() != null) {
                    String userId = session.getMetadata().get("userId");
                    String tier = session.getMetadata().get("planTier");
                    String currency = session.getMetadata().get("billingCurrency");
                    if (userId != null && tier != null) {
                        subscriptionService.syncFromStripe(
                                userId,
                                PlanTier.fromString(tier),
                                session.getCustomer(),
                                session.getSubscription(),
                                "active",
                                null,
                                currency
                        );
                    }
                }
            }
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Webhook handler error");
        }
        return ResponseEntity.ok(Map.of("received", "true"));
    }

    private String priceIdFor(String tier, String currency) {
        String key = tier + ":" + currency;
        Map<String, String> map = new LinkedHashMap<>();
        map.put("PRO:EUR", priceProEur);
        map.put("PRO:INR", priceProInr);
        map.put("ENTERPRISE:EUR", priceEnterpriseEur);
        map.put("ENTERPRISE:INR", priceEnterpriseInr);
        return map.get(key);
    }

    private boolean isProduction() {
        return Arrays.stream(environment.getActiveProfiles()).anyMatch(p -> p.equalsIgnoreCase("prod") || p.equalsIgnoreCase("production"))
                || "production".equalsIgnoreCase(System.getenv("NODE_ENV"));
    }

    private String frontendBase() {
        String first = frontendUrl.split(",")[0].trim();
        return first.replaceAll("/$", "");
    }
}
