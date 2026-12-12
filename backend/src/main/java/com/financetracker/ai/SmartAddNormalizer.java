package com.financetracker.ai;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/** Straight port of server/lib/smartAddNormalize.ts currency/account helpers. */
public final class SmartAddNormalizer {

    private SmartAddNormalizer() {}

    public static Optional<String> normalizeCurrencyCode(Object c) {
        if (!(c instanceof String s)) {
            return Optional.empty();
        }
        String trimmed = s.trim();
        if (trimmed.isEmpty()) {
            return Optional.empty();
        }
        if (trimmed.matches("(?i).*€.*") || trimmed.toLowerCase(Locale.ROOT).matches(".*\\beuros?\\b.*")) {
            return Optional.of("EUR");
        }
        String u = trimmed.toUpperCase(Locale.ROOT).replaceAll("[^A-Z]", "");
        return u.length() >= 3 ? Optional.of(u.substring(0, 3)) : Optional.empty();
    }

    public static String moneyScale4(Object value) {
        if (value == null) {
            return "0.0000";
        }
        String text = String.valueOf(value).trim();
        if (text.isEmpty()) {
            return "0.0000";
        }
        try {
            return new BigDecimal(text).setScale(4, RoundingMode.HALF_EVEN).toPlainString();
        } catch (NumberFormatException ex) {
            return "0.0000";
        }
    }

    public static Optional<Map<String, Object>> resolveAccountFromHint(
            List<Map<String, Object>> accounts, Object hint, String currencyIso) {
        if (accounts == null || accounts.isEmpty()) {
            return Optional.empty();
        }
        String raw = hint == null ? "" : String.valueOf(hint).trim();
        if (raw.isEmpty()) {
            return pickByCurrencyOrPrimary(accounts, currencyIso);
        }
        Optional<Map<String, Object>> byId = accounts.stream()
                .filter(a -> raw.equals(String.valueOf(a.get("id"))))
                .findFirst();
        if (byId.isPresent()) {
            return byId;
        }
        String n = raw.toLowerCase(Locale.ROOT);
        Optional<Map<String, Object>> exact = accounts.stream()
                .filter(a -> n.equals(str(a.get("name")).toLowerCase(Locale.ROOT)))
                .findFirst();
        if (exact.isPresent()) {
            return exact;
        }
        Optional<Map<String, Object>> contains = accounts.stream()
                .filter(a -> {
                    String an = str(a.get("name")).toLowerCase(Locale.ROOT);
                    String bn = str(a.get("bank")).toLowerCase(Locale.ROOT);
                    return an.contains(n) || n.contains(an) || bn.contains(n) || n.contains(bn);
                })
                .findFirst();
        if (contains.isPresent()) {
            return contains;
        }
        if (raw.matches("(?i).*\\brev\\b.*") || raw.toLowerCase(Locale.ROOT).contains("revolut")) {
            Optional<Map<String, Object>> rev = accounts.stream()
                    .filter(a -> str(a.get("name")).toLowerCase(Locale.ROOT).contains("revolut")
                            || str(a.get("bank")).toLowerCase(Locale.ROOT).contains("revolut")
                            || str(a.get("name")).matches("(?i).*\\brev\\b.*"))
                    .findFirst();
            if (rev.isPresent()) {
                return rev;
            }
        }
        return pickByCurrencyOrPrimary(accounts, currencyIso);
    }

    private static Optional<Map<String, Object>> pickByCurrencyOrPrimary(
            List<Map<String, Object>> accounts, String currencyIso) {
        String ccy = currencyIso == null ? "" : currencyIso.toUpperCase(Locale.ROOT);
        if (!ccy.isBlank()) {
            Optional<Map<String, Object>> primary = accounts.stream()
                    .filter(a -> Boolean.TRUE.equals(a.get("isPrimary"))
                            && ccy.equalsIgnoreCase(str(a.get("currency"))))
                    .findFirst();
            if (primary.isPresent()) {
                return primary;
            }
            Optional<Map<String, Object>> any = accounts.stream()
                    .filter(a -> ccy.equalsIgnoreCase(str(a.get("currency"))))
                    .findFirst();
            if (any.isPresent()) {
                return any;
            }
        }
        return accounts.stream()
                .filter(a -> Boolean.TRUE.equals(a.get("isPrimary")))
                .findFirst()
                .or(() -> Optional.of(accounts.get(0)));
    }

    private static String str(Object value) {
        return value == null ? "" : String.valueOf(value);
    }
}
