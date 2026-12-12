package com.financetracker.billing;

import com.financetracker.model.AppUser;
import com.financetracker.model.PlanTier;
import com.financetracker.repository.AppUserRepository;
import com.financetracker.service.SubscriptionService;
import com.financetracker.util.Guards;
import com.stripe.Stripe;
import com.stripe.exception.SignatureVerificationException;
import com.stripe.model.Customer;
import com.stripe.model.Event;
import com.stripe.model.Invoice;
import com.stripe.model.Subscription;
import com.stripe.model.checkout.Session;
import com.stripe.net.Webhook;
import com.stripe.param.CustomerCreateParams;
import com.stripe.param.checkout.SessionCreateParams;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Slf4j
@RestController
@RequestMapping("/api/billing")
@RequiredArgsConstructor
public class BillingController {

    private final SubscriptionService subscriptionService;
    private final AppUserRepository appUserRepository;
    private final Environment environment;

    @Value("${STRIPE_SECRET_KEY:}")
    private String stripeSecretKey;

    @Value("${STRIPE_WEBHOOK_SECRET:}")
    private String stripeWebhookSecret;

    @Value("${FRONTEND_URL:}")
    private String frontendUrl;

    @Value("${STRIPE_PRICE_PRO_EUR:}")
    private String stripePriceProEur;

    @Value("${STRIPE_PRICE_PRO_INR:}")
    private String stripePriceProInr;

    @Value("${STRIPE_PRICE_PRO:}")
    private String stripePricePro;

    @Value("${STRIPE_PRICE_ENTERPRISE_EUR:}")
    private String stripePriceEnterpriseEur;

    @Value("${STRIPE_PRICE_ENTERPRISE_INR:}")
    private String stripePriceEnterpriseInr;

    @Value("${STRIPE_PRICE_ENTERPRISE:}")
    private String stripePriceEnterprise;

    @GetMapping("/plans")
    public Map<String, Object> plans() {
        List<Map<String, Object>> tiers = new ArrayList<>();
        tiers.add(freeTier());
        tiers.add(proTier());
        tiers.add(enterpriseTier());
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("tiers", tiers);
        body.put("currencies", List.of("EUR", "INR"));
        return body;
    }

    @PostMapping("/checkout")
    public ResponseEntity<Map<String, Object>> checkout(
        @RequestHeader("X-User-Id") String userId,
        @RequestBody Map<String, Object> body) {
        Guards.requireUser(userId);
        String tier = String.valueOf(body.getOrDefault("tier", "")).toUpperCase();
        String currency = String.valueOf(body.getOrDefault("currency", "EUR")).toUpperCase();
        if (!"PRO".equals(tier) && !"ENTERPRISE".equals(tier)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "tier must be PRO or ENTERPRISE");
        }
        if (!"EUR".equals(currency) && !"INR".equals(currency)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "currency must be EUR or INR");
        }
        String frontend = resolveFrontendBaseUrl();

        if (isStripeUnset()) {
            if (isProduction()) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Billing is not configured");
            }
            try {
                subscriptionService.syncFromStripe(
                    userId,
                    PlanTier.fromString(tier),
                    null,
                    null,
                    "dev_mock",
                    null,
                    currency
                );
                return ResponseEntity.ok(Map.of(
                    "url", frontend + "/app/settings?billing=success&dev=1",
                    "devMock", true
                ));
            } catch (Exception ex) {
                log.error("[billing] dev mock checkout failed: {}", ex.getMessage());
                throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Dev billing mock failed");
            }
        }

        ensureStripeClient();
        String priceId = priceIdFor(tier, currency);
        if (priceId == null || priceId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "No Stripe price configured for " + tier + " " + currency);
        }
        AppUser user = appUserRepository.findById(userId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
        try {
            SessionCreateParams.Builder params = SessionCreateParams.builder()
                .setMode(SessionCreateParams.Mode.SUBSCRIPTION)
                .setClientReferenceId(userId)
                .addLineItem(SessionCreateParams.LineItem.builder()
                    .setPrice(priceId)
                    .setQuantity(1L)
                    .build())
                .setSuccessUrl(frontend + "/app/settings?billing=success")
                .setCancelUrl(frontend + "/app/settings?billing=cancel")
                .putMetadata("userId", userId)
                .putMetadata("tier", tier)
                .putMetadata("currency", currency)
                .setSubscriptionData(SessionCreateParams.SubscriptionData.builder()
                    .putMetadata("userId", userId)
                    .putMetadata("tier", tier)
                    .putMetadata("currency", currency)
                    .build());
            if (user.getEmail() != null && !user.getEmail().isBlank()) {
                params.setCustomerEmail(user.getEmail());
            }
            Session session = Session.create(params.build());
            return ResponseEntity.ok(Map.of("url", Objects.requireNonNullElse(session.getUrl(), "")));
        } catch (Exception ex) {
            log.error("[billing] checkout error: {}", ex.getMessage());
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to create checkout session");
        }
    }

    @PostMapping("/portal")
    public ResponseEntity<Map<String, Object>> portal(@RequestHeader("X-User-Id") String userId) {
        Guards.requireUser(userId);
        String frontend = resolveFrontendBaseUrl();

        if (isStripeUnset()) {
            if (isProduction()) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Billing is not configured");
            }
            return ResponseEntity.ok(Map.of(
                "url", frontend + "/app/settings?billing=portal&dev=1",
                "devMock", true
            ));
        }

        ensureStripeClient();
        AppUser user = appUserRepository.findById(userId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
        try {
            String customerId = user.getStripeCustomerId();
            if (customerId == null || customerId.isBlank()) {
                CustomerCreateParams.Builder customerParams = CustomerCreateParams.builder()
                    .putMetadata("userId", userId);
                if (user.getEmail() != null && !user.getEmail().isBlank()) {
                    customerParams.setEmail(user.getEmail());
                }
                Customer customer = Customer.create(customerParams.build());
                customerId = customer.getId();
                subscriptionService.syncFromStripe(
                    userId,
                    user.getPlanTier(),
                    customerId,
                    user.getStripeSubscriptionId(),
                    user.getSubscriptionStatus(),
                    user.getCurrentPeriodEnd(),
                    user.getBillingCurrency()
                );
            }
            com.stripe.model.billingportal.Session portal = com.stripe.model.billingportal.Session.create(
                com.stripe.param.billingportal.SessionCreateParams.builder()
                    .setCustomer(customerId)
                    .setReturnUrl(frontend + "/app/settings")
                    .build()
            );
            return ResponseEntity.ok(Map.of("url", Objects.requireNonNullElse(portal.getUrl(), "")));
        } catch (Exception ex) {
            log.error("[billing] portal error: {}", ex.getMessage());
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to open billing portal");
        }
    }

    @PostMapping("/webhook")
    @Transactional
    public ResponseEntity<Map<String, Object>> webhook(
        @RequestBody String payload,
        @RequestHeader(value = "Stripe-Signature", required = false) String stripeSignature) {
        if (isStripeUnset() || stripeWebhookSecret == null || stripeWebhookSecret.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Webhook not configured");
        }
        if (stripeSignature == null || stripeSignature.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Missing stripe-signature");
        }
        ensureStripeClient();
        Event event;
        try {
            event = Webhook.constructEvent(payload, stripeSignature, stripeWebhookSecret);
        } catch (SignatureVerificationException ex) {
            log.error("[billing] webhook signature failed: {}", ex.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid signature");
        }
        try {
            handleStripeEvent(event);
            return ResponseEntity.ok(Map.of("received", true));
        } catch (Exception ex) {
            log.error("[billing] webhook handler error: {}", ex.getMessage());
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Webhook handler failed");
        }
    }

    private void handleStripeEvent(Event event) throws Exception {
        switch (event.getType()) {
            case "checkout.session.completed" -> {
                Session session = (Session) event.getDataObjectDeserializer().getObject().orElse(null);
                if (session == null) {
                    session = (Session) event.getData().getObject();
                }
                String userId = session.getClientReferenceId();
                if (userId == null || userId.isBlank()) {
                    Map<String, String> meta = session.getMetadata();
                    if (meta != null) {
                        userId = meta.get("userId");
                    }
                }
                if (userId == null || userId.isBlank()) {
                    break;
                }
                String subId = session.getSubscription();
                String tier = upperMeta(session.getMetadata(), "tier", "PRO");
                String currency = upperMeta(session.getMetadata(), "currency", "EUR");
                String customerId = session.getCustomer();
                subscriptionService.syncFromStripe(
                    userId,
                    PlanTier.fromString(tier),
                    customerId,
                    subId,
                    "active",
                    null,
                    currency
                );
            }
            case "customer.subscription.updated", "customer.subscription.deleted" -> {
                Subscription sub = (Subscription) event.getDataObjectDeserializer().getObject().orElse(null);
                if (sub == null) {
                    sub = (Subscription) event.getData().getObject();
                }
                String userId = metaString(sub.getMetadata(), "userId");
                if (userId == null || userId.isBlank()) {
                    break;
                }
                String priceId = sub.getItems() != null && !sub.getItems().getData().isEmpty()
                    ? sub.getItems().getData().get(0).getPrice().getId()
                    : "";
                boolean active = "active".equals(sub.getStatus()) || "trialing".equals(sub.getStatus());
                PlanTier tier = active ? resolvePlanFromPriceId(priceId) : PlanTier.FREE;
                Instant periodEnd = sub.getCurrentPeriodEnd() != null
                    ? Instant.ofEpochSecond(sub.getCurrentPeriodEnd())
                    : null;
                subscriptionService.syncFromStripe(
                    userId,
                    tier,
                    customerIdString(sub.getCustomer()),
                    sub.getId(),
                    sub.getStatus(),
                    periodEnd,
                    resolveCurrencyFromPriceId(priceId)
                );
            }
            case "invoice.payment_failed" -> {
                Invoice invoice = (Invoice) event.getDataObjectDeserializer().getObject().orElse(null);
                if (invoice == null) {
                    invoice = (Invoice) event.getData().getObject();
                }
                String subId = invoice.getSubscription();
                if (subId == null || subId.isBlank()) {
                    break;
                }
                Subscription sub = Subscription.retrieve(subId);
                String userId = metaString(sub.getMetadata(), "userId");
                if (userId == null || userId.isBlank()) {
                    break;
                }
                String priceId = sub.getItems() != null && !sub.getItems().getData().isEmpty()
                    ? sub.getItems().getData().get(0).getPrice().getId()
                    : "";
                Instant periodEnd = sub.getCurrentPeriodEnd() != null
                    ? Instant.ofEpochSecond(sub.getCurrentPeriodEnd())
                    : null;
                subscriptionService.syncFromStripe(
                    userId,
                    resolvePlanFromPriceId(priceId),
                    customerIdString(sub.getCustomer()),
                    sub.getId(),
                    "past_due",
                    periodEnd,
                    resolveCurrencyFromPriceId(priceId)
                );
            }
            default -> {
            }
        }
    }

    private static String metaString(Map<String, String> meta, String key) {
        if (meta == null) {
            return null;
        }
        return meta.get(key);
    }

    private static String upperMeta(Map<String, String> meta, String key, String defaultValue) {
        String v = metaString(meta, key);
        if (v == null || v.isBlank()) {
            return defaultValue;
        }
        return v.toUpperCase();
    }

    private static String customerIdString(Object customer) {
        if (customer == null) {
            return null;
        }
        return customer.toString();
    }

    private PlanTier resolvePlanFromPriceId(String priceId) {
        if (priceId == null || priceId.isBlank()) {
            return PlanTier.FREE;
        }
        if (matchesPrice(priceId, stripePriceProEur, stripePriceProInr, stripePricePro)) {
            return PlanTier.PRO;
        }
        if (matchesPrice(priceId, stripePriceEnterpriseEur, stripePriceEnterpriseInr, stripePriceEnterprise)) {
            return PlanTier.ENTERPRISE;
        }
        return PlanTier.FREE;
    }

    private String resolveCurrencyFromPriceId(String priceId) {
        if (priceId != null && (priceId.equals(stripePriceProInr) || priceId.equals(stripePriceEnterpriseInr))) {
            return "INR";
        }
        if (priceId != null && (priceId.equals(stripePriceProEur) || priceId.equals(stripePriceEnterpriseEur)
            || priceId.equals(stripePricePro) || priceId.equals(stripePriceEnterprise))) {
            return "EUR";
        }
        return null;
    }

    private static boolean matchesPrice(String priceId, String... candidates) {
        for (String c : candidates) {
            if (c != null && !c.isBlank() && c.equals(priceId)) {
                return true;
            }
        }
        return false;
    }

    private String priceIdFor(String tier, String currency) {
        if ("PRO".equals(tier) && "EUR".equals(currency)) {
            return firstNonBlank(stripePriceProEur, stripePricePro);
        }
        if ("PRO".equals(tier) && "INR".equals(currency)) {
            return stripePriceProInr;
        }
        if ("ENTERPRISE".equals(tier) && "EUR".equals(currency)) {
            return firstNonBlank(stripePriceEnterpriseEur, stripePriceEnterprise);
        }
        if ("ENTERPRISE".equals(tier) && "INR".equals(currency)) {
            return stripePriceEnterpriseInr;
        }
        return null;
    }

    private static String firstNonBlank(String primary, String fallback) {
        if (primary != null && !primary.isBlank()) {
            return primary;
        }
        if (fallback != null && !fallback.isBlank()) {
            return fallback;
        }
        return null;
    }

    private boolean isStripeUnset() {
        return stripeSecretKey == null || stripeSecretKey.isBlank();
    }

    private boolean isProduction() {
        List<String> profiles = Arrays.asList(environment.getActiveProfiles());
        return profiles.contains("production") || profiles.contains("prod");
    }

    private void ensureStripeClient() {
        Stripe.apiKey = stripeSecretKey;
    }

    private String resolveFrontendBaseUrl() {
        String configured = frontendUrl == null ? "" : frontendUrl.split(",")[0].trim();
        if (!configured.isBlank()) {
            return configured.replaceAll("/$", "");
        }
        return "http://localhost:3000";
    }

    private static Map<String, Object> freeTier() {
        Map<String, Object> prices = Map.of("EUR", 0, "INR", 0);
        Map<String, Object> features = new LinkedHashMap<>();
        features.put("bankAccounts", 3);
        features.put("budgets", 3);
        features.put("savingsGoals", 3);
        features.put("aiHelpsPerMonth", 5);
        Map<String, Object> tier = new LinkedHashMap<>();
        tier.put("id", "FREE");
        tier.put("name", "Free");
        tier.put("prices", prices);
        tier.put("features", features);
        return tier;
    }

    private static Map<String, Object> proTier() {
        Map<String, Object> prices = Map.of("EUR", 49, "INR", 4499);
        Map<String, Object> features = new LinkedHashMap<>();
        features.put("bankAccounts", 10);
        features.put("budgets", 10);
        features.put("savingsGoals", 10);
        features.put("loans", 10);
        features.put("recurring", 10);
        features.put("investments", 10);
        features.put("incomeSources", 10);
        features.put("familyMembers", 3);
        features.put("aiHelpsPerMonth", 100);
        features.put("analytics", true);
        Map<String, Object> tier = new LinkedHashMap<>();
        tier.put("id", "PRO");
        tier.put("name", "Pro");
        tier.put("prices", prices);
        tier.put("features", features);
        return tier;
    }

    private static Map<String, Object> enterpriseTier() {
        Map<String, Object> prices = Map.of("EUR", 79, "INR", 7499);
        Map<String, Object> features = new LinkedHashMap<>();
        features.put("unlimited", true);
        features.put("aiHelpsPerMonth", null);
        features.put("analytics", true);
        Map<String, Object> tier = new LinkedHashMap<>();
        tier.put("id", "ENTERPRISE");
        tier.put("name", "Enterprise");
        tier.put("prices", prices);
        tier.put("features", features);
        return tier;
    }
}