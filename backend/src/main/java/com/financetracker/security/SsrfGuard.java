package com.financetracker.security;

import java.net.URI;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * URL allowlist for outbound HTTP clients (NVIDIA and later market-data fetchers).
 * Does not open sockets; callers must check {@link #allow(String)} before connect.
 */
public final class SsrfGuard {

    private static final String NVIDIA_HOST = "integrate.api.nvidia.com";
    private static final String ALPHA_VANTAGE_HOST = "www.alphavantage.co";

    private SsrfGuard() {}

    /**
     * Returns true only for https URLs whose host is NVIDIA, Alpha Vantage,
     * or listed in {@code SSRF_ALLOWLIST}.
     *
     * <p>ponytail: this sub-phase does not resolve DNS. Before Phase 2 fetchers, upgrade to
     * resolve the hostname and reject private / link-local / loopback ranges after lookup.
     */
    public static boolean allow(String url) {
        if (url == null || url.isBlank()) {
            return false;
        }
        final URI uri;
        try {
            uri = URI.create(url.trim());
        } catch (IllegalArgumentException ex) {
            return false;
        }
        if (!"https".equalsIgnoreCase(uri.getScheme())) {
            return false;
        }
        if (uri.getUserInfo() != null) {
            return false;
        }
        String host = uri.getHost();
        if (host == null || host.isBlank()) {
            return false;
        }
        host = host.toLowerCase(Locale.ROOT);
        if (isIpLiteral(host)) {
            return false;
        }
        if (NVIDIA_HOST.equals(host) || ALPHA_VANTAGE_HOST.equals(host)) {
            return true;
        }
        return allowlist().contains(host);
    }

    private static Set<String> allowlist() {
        String raw = System.getenv("SSRF_ALLOWLIST");
        if (raw == null || raw.isBlank()) {
            return Set.of();
        }
        return Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .map(s -> s.toLowerCase(Locale.ROOT))
                .collect(Collectors.toUnmodifiableSet());
    }

    private static boolean isIpLiteral(String host) {
        if (host.startsWith("[") && host.endsWith("]")) {
            return true;
        }
        if (host.chars().allMatch(c -> (c >= '0' && c <= '9') || c == '.')) {
            return true;
        }
        // IPv6 without brackets (rare in URI host) or hex-dot forms
        return host.indexOf(':') >= 0;
    }
}
