package com.financetracker.security;

import com.financetracker.model.AppUser;
import com.financetracker.model.RefreshSession;
import com.financetracker.repository.AppUserRepository;
import com.financetracker.repository.RefreshSessionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Optional;

@Service
@RequiredArgsConstructor
public class RefreshSessionService {

    public static final long INACTIVITY_LIMIT_SECONDS = 3600L;
    public static final Duration SESSION_TTL = Duration.ofDays(7);

    private final RefreshSessionRepository repository;
    private final AppUserRepository userRepository;

    public record SessionClaims(String userId, String email, String displayName) {}

    public record RotationResult(String rawToken, SessionClaims claims) {}

    @Transactional
    public String create(String userId, String email, String displayName) {
        Instant now = Instant.now();
        String raw = newRawToken();
        RefreshSession session = RefreshSession.builder()
                .tokenHash(hash(raw))
                .userId(userId)
                .email(email)
                .displayName(displayName)
                .createdAt(now)
                .lastActivityAt(now)
                .expiresAt(now.plus(SESSION_TTL))
                .build();
        repository.save(session);
        return raw;
    }

    /**
     * Rotates a refresh token in one transaction. Returns empty when the client must log in again
     * (missing/reused token, inactivity, expiry, or password change).
     */
    @Transactional
    public Optional<RotationResult> rotate(String rawOldToken) {
        return rotate(rawOldToken, null);
    }

    /**
     * @param reuseUserId when the old hash is already gone, every session for this user is deleted
     *                    (refresh-token reuse). Pass the uid from the companion access cookie when known.
     */
    @Transactional
    public Optional<RotationResult> rotate(String rawOldToken, String reuseUserId) {
        if (rawOldToken == null || rawOldToken.isBlank()) {
            return Optional.empty();
        }
        String oldHash = hash(rawOldToken);
        Optional<RefreshSession> existing = repository.findById(oldHash);
        if (existing.isEmpty()) {
            if (reuseUserId != null && !reuseUserId.isBlank()) {
                repository.deleteByUserId(reuseUserId);
            }
            return Optional.empty();
        }
        RefreshSession session = existing.get();
        Instant now = Instant.now();

        if (now.isAfter(session.getExpiresAt())
                || Duration.between(session.getLastActivityAt(), now).getSeconds() > INACTIVITY_LIMIT_SECONDS) {
            repository.deleteByUserId(session.getUserId());
            return Optional.empty();
        }

        Optional<AppUser> userOpt = userRepository.findById(session.getUserId());
        if (userOpt.isEmpty()) {
            repository.deleteByUserId(session.getUserId());
            return Optional.empty();
        }
        AppUser user = userOpt.get();
        if (user.getPasswordChangedAt() != null
                && user.getPasswordChangedAt().isAfter(session.getCreatedAt())) {
            repository.deleteByUserId(session.getUserId());
            return Optional.empty();
        }

        // Delete-then-insert in this TX. If the row vanished under us, treat as reuse.
        long removed = repository.deleteByTokenHash(oldHash);
        if (removed == 0) {
            repository.deleteByUserId(session.getUserId());
            return Optional.empty();
        }

        String rawNew = newRawToken();
        Instant created = now;
        RefreshSession next = RefreshSession.builder()
                .tokenHash(hash(rawNew))
                .userId(session.getUserId())
                .email(session.getEmail())
                .displayName(session.getDisplayName())
                .createdAt(created)
                .lastActivityAt(now)
                .expiresAt(created.plus(SESSION_TTL))
                .build();
        repository.save(next);
        return Optional.of(new RotationResult(
                rawNew,
                new SessionClaims(session.getUserId(), session.getEmail(), session.getDisplayName())));
    }

    @Transactional
    public void revokeAll(String userId) {
        repository.deleteByUserId(userId);
    }

    @Transactional
    public void revoke(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) {
            return;
        }
        repository.deleteByTokenHash(hash(rawToken));
    }

    static String hash(String raw) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(bytes);
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    static String newRawToken() {
        byte[] bytes = new byte[32];
        try {
            SecureRandom.getInstanceStrong().nextBytes(bytes);
        } catch (Exception ex) {
            new SecureRandom().nextBytes(bytes);
        }
        return HexFormat.of().formatHex(bytes);
    }
}
