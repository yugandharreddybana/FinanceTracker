package com.financetracker.ledger;

import java.security.SecureRandom;
import java.util.Base64;

final class LedgerIds {
    private static final SecureRandom RANDOM = new SecureRandom();

    private LedgerIds() {}

    /** {@code prefix} + 22 url-safe chars (e.g. {@code jrn_…}). */
    static String next(String prefix) {
        byte[] bytes = new byte[16];
        RANDOM.nextBytes(bytes);
        String encoded = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        if (encoded.length() < 22) {
            return prefix + encoded;
        }
        return prefix + encoded.substring(0, 22);
    }

    static String hex8() {
        byte[] bytes = new byte[4];
        RANDOM.nextBytes(bytes);
        StringBuilder sb = new StringBuilder(8);
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }
}
