package com.financetracker.config;

import com.financetracker.security.CsrfCookieFilter;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.annotation.web.configurers.HeadersConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

/**
 * Phase3.0004: Enterprise-grade Spring Security setup.
 * Replaces basic custom FilterRegistrationBean with standard Spring Security Context.
 * Defines explicit whitelist, protects all REST APIs under /api/**, and restricts
 * H2 console to localhost/dev profiles.
 */
@Configuration
@EnableWebSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final CsrfCookieFilter csrfCookieFilter;

    @Value("${spring.profiles.active:dev}")
    private String activeProfiles;

    @Value("${app.allowed-origins}")
    private String allowedOrigins;

    @Value("${FRONTEND_URL:}")
    private String frontendUrl;

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        boolean isDev = Arrays.asList(activeProfiles.split(",")).contains("dev");

        http
            .csrf(AbstractHttpConfigurer::disable)
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> {
                // Permit all pre-flight OPTIONS requests
                auth.requestMatchers(org.springframework.http.HttpMethod.OPTIONS, "/**").permitAll();
                
                // Whitelist public API entry points
                auth.requestMatchers("/api/health").permitAll();
                auth.requestMatchers("/api/auth/login").permitAll();
                auth.requestMatchers("/api/auth/register").permitAll();
                auth.requestMatchers("/api/auth/demo-login").permitAll();
                auth.requestMatchers("/api/auth/logout").permitAll();
                auth.requestMatchers("/api/auth/forgot-password").permitAll();
                auth.requestMatchers("/api/auth/reset-password").permitAll();
                auth.requestMatchers("/api/auth/webauthn/login/**").permitAll();
                auth.requestMatchers("/api/billing/plans").permitAll();
                auth.requestMatchers("/api/billing/webhook").permitAll();
                // /me requires auth via cookie or Bearer
                
                // Phase3.0005: Limit H2 console endpoints strictly to dev profile
                if (isDev) {
                    auth.requestMatchers("/h2-console/**").permitAll();
                }
                
                // Lock down all business logic endpoints
                auth.requestMatchers("/api/**").authenticated();
                auth.anyRequest().denyAll();
            });

        // Permit iframe rendering for H2 console in local dev only
        if (isDev) {
            http.headers(headers -> headers.frameOptions(HeadersConfigurer.FrameOptionsConfig::sameOrigin));
        }

        // Double-submit CSRF before JWT so cookie-session mutations fail fast
        http.addFilterBefore(csrfCookieFilter, JwtAuthenticationFilter.class);
        http.addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        
        List<String> origins = new java.util.ArrayList<>();
        if (allowedOrigins != null && !allowedOrigins.isBlank()) {
            Arrays.stream(allowedOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .forEach(origins::add);
        }
        if (frontendUrl != null && !frontendUrl.isBlank()) {
            Arrays.stream(frontendUrl.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .forEach(origin -> {
                    if (!origins.contains(origin)) {
                        origins.add(origin);
                    }
                });
        }
        if (origins.isEmpty()) {
            origins.add("http://localhost:5174");
            origins.add("http://localhost:5173");
            origins.add("http://127.0.0.1:5174");
        }
        
        configuration.setAllowedOrigins(origins);
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of(
            "Authorization",
            "Content-Type",
            "X-User-Id",
            "X-Requested-With",
            "X-Idempotency-Key",
            "X-Subscription-Sync-Secret",
            "X-CSRF-Token"
        ));
        configuration.setAllowCredentials(true);
        configuration.setExposedHeaders(List.of("Set-Cookie"));
        configuration.setMaxAge(3600L);
        
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
