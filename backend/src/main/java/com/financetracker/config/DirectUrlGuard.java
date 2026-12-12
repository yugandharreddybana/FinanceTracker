package com.financetracker.config;

import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.util.Arrays;

/**
 * Sub-Phase 1.3: Flyway must use the direct (non-pooler) Postgres URL.
 * The H2 {@code dev} profile disables Flyway, so this guard skips there.
 */
@Component
public class DirectUrlGuard {

    private final Environment environment;
    private final String directUrl;
    private final boolean flywayEnabled;

    public DirectUrlGuard(
            Environment environment,
            @Value("${DB_DIRECT_URL:}") String directUrl,
            @Value("${spring.flyway.enabled:true}") boolean flywayEnabled) {
        this.environment = environment;
        this.directUrl = directUrl;
        this.flywayEnabled = flywayEnabled;
    }

    @PostConstruct
    void requireDirectUrlOutsideDev() {
        boolean isDev = Arrays.asList(environment.getActiveProfiles()).contains("dev");
        if (isDev || !flywayEnabled) {
            return;
        }
        if (directUrl == null || directUrl.isBlank()) {
            throw new IllegalStateException(
                    "DB_DIRECT_URL is required when Flyway is enabled (direct Postgres :5432, not the pooler).");
        }
    }
}
