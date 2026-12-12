package com.financetracker.controller;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.financetracker.dto.AuthUserDto;
import com.financetracker.model.AppUser;
import com.financetracker.notify.PasswordMailer;
import com.financetracker.security.AuthCookieService;
import com.financetracker.security.JwtTokenService;
import com.financetracker.security.RefreshSessionService;
import com.financetracker.service.UserService;
import com.financetracker.sync.CacheEntry;
import com.financetracker.sync.CacheEntryRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final UserService userService;
    private final JwtTokenService jwtTokenService;
    private final RefreshSessionService refreshSessionService;
    private final AuthCookieService authCookieService;
    private final PasswordMailer passwordMailer;
    private final CacheEntryRepository cacheEntryRepository;

    @Value("${DEMO_PASSWORD:}")
    private String demoPassword;

    @Value("${FRONTEND_URL:http://localhost:5174}")
    private String frontendUrl;

    private final SecureRandom secureRandom = new SecureRandom();

    @PostMapping("/register")
    public ResponseEntity<Map<String, AuthUserDto>> register(
            @RequestBody RegisterRequest request,
            HttpServletResponse response) {
        validatePassword(request.getPassword());
        AppUser user = userService.register(request.getEmail(), request.getPassword(), request.getName());
        issueSession(user, response);
        return ResponseEntity.ok(Map.of("user", AuthUserDto.from(user)));
    }

    @PostMapping("/login")
    public ResponseEntity<Map<String, AuthUserDto>> login(
            @RequestBody LoginRequest request,
            HttpServletResponse response) {
        AppUser user = userService.authenticate(request.getEmail(), request.getPassword());
        issueSession(user, response);
        return ResponseEntity.ok(Map.of("user", AuthUserDto.from(user)));
    }

    @PostMapping("/demo-login")
    public ResponseEntity<Map<String, AuthUserDto>> demoLogin(HttpServletResponse response) {
        if (demoPassword == null || demoPassword.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Demo user is not seeded");
        }
        Optional<AppUser> demo = userService.findByEmail("demo@yugifinance.com");
        if (demo.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Demo user is not seeded");
        }
        AppUser user = userService.authenticate("demo@yugifinance.com", demoPassword);
        issueSession(user, response);
        return ResponseEntity.ok(Map.of("user", AuthUserDto.from(user)));
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest request, HttpServletResponse response) {
        String refresh = AuthCookieService.readCookie(request, AuthCookieService.REFRESH_COOKIE);
        if (refresh != null) {
            refreshSessionService.revoke(refresh);
        }
        authCookieService.clearSessionCookies(response);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    public ResponseEntity<Map<String, AuthUserDto>> me() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || auth.getPrincipal() == null || "anonymousUser".equals(auth.getPrincipal())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Not authenticated");
        }
        String uid = String.valueOf(auth.getPrincipal());
        AppUser user = userService.findById(uid)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Not authenticated"));
        return ResponseEntity.ok(Map.of("user", AuthUserDto.from(user)));
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<Map<String, Object>> forgotPassword(@RequestBody ForgotPasswordRequest request) {
        String email = request.getEmail() == null ? "" : request.getEmail().trim().toLowerCase();
        if (!email.isBlank()) {
            Optional<AppUser> user = userService.findByEmail(email);
            if (user.isPresent() && passwordMailer.configured()) {
                String otp = String.format("%06d", secureRandom.nextInt(1_000_000));
                cacheEntryRepository.save(CacheEntry.builder()
                        .cacheKey("pwd_otp:" + email)
                        .payload("\"" + otp + "\"")
                        .expiresAt(Instant.now().plusSeconds(900))
                        .build());
                String link = frontendUrl.split(",")[0].trim().replaceAll("/$", "")
                        + "/reset-password?email=" + email;
                passwordMailer.sendPasswordReset(email, otp, link);
            }
        }
        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "If that email exists, a reset code has been sent."
        ));
    }

    @PostMapping("/change-password")
    public ResponseEntity<Void> changePassword(@RequestBody ChangePasswordRequest request) {
        validatePassword(request.getNewPassword());
        userService.updatePassword(request.getUserId(), request.getOldPassword(), request.getNewPassword());
        return ResponseEntity.ok().build();
    }

    @PostMapping("/reset-password")
    public ResponseEntity<Map<String, Boolean>> resetPassword(@RequestBody ResetPasswordRequest request) {
        validatePassword(request.getNewPassword());
        String email = request.getEmail() == null ? "" : request.getEmail().trim().toLowerCase();
        String otp = request.getOtp() == null ? "" : request.getOtp().trim();
        if (email.isBlank() || otp.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Either email+otp OR token must be supplied");
        }
        CacheEntry entry = cacheEntryRepository.findById("pwd_otp:" + email)
                .filter(e -> e.getExpiresAt().isAfter(Instant.now()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired reset code"));
        String stored = entry.getPayload() == null ? "" : entry.getPayload().replace("\"", "");
        if (!stored.equals(otp)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired reset code");
        }
        userService.forceResetPassword(email, request.getNewPassword());
        cacheEntryRepository.deleteById("pwd_otp:" + email);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @PostMapping("/verify-email")
    public ResponseEntity<Void> verifyEmail(@RequestBody VerifyEmailRequest request) {
        userService.setEmailVerified(request.getEmail(), true);
        return ResponseEntity.ok().build();
    }

    @DeleteMapping("/by-email")
    public ResponseEntity<Void> deleteByEmail(@RequestParam String email) {
        userService.deleteUserByEmail(email);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/find-user")
    public ResponseEntity<AuthUserDto> findUser(@RequestParam String email) {
        return userService.findByEmail(email)
                .map(AuthUserDto::from)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/find-user-by-id")
    public ResponseEntity<AuthUserDto> findUserById(@RequestParam String id) {
        return userService.findById(id)
                .map(AuthUserDto::from)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    private void issueSession(AppUser user, HttpServletResponse response) {
        String access = jwtTokenService.createAccessToken(
                user.getId(), user.getEmail(), user.getDisplayName());
        String refresh = refreshSessionService.create(
                user.getId(), user.getEmail(),
                user.getDisplayName() != null ? user.getDisplayName() : "");
        String csrf = authCookieService.newCsrfToken();
        authCookieService.setSessionCookies(response, access, refresh, csrf);
    }

    private static void validatePassword(String password) {
        if (password == null || password.length() < 8 || password.length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password length must be 8 to 200");
        }
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = false)
    public static class RegisterRequest {
        @Email
        @NotBlank
        private String email;
        @NotBlank
        @Size(min = 8, max = 200)
        private String password;
        private String name;

        @JsonAnySetter
        public void rejectUnknown(String key, Object value) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid request");
        }
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = false)
    public static class LoginRequest {
        @Email
        @NotBlank
        private String email;
        @NotBlank
        private String password;

        @JsonAnySetter
        public void rejectUnknown(String key, Object value) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid request");
        }
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = false)
    public static class ChangePasswordRequest {
        private String userId;
        private String oldPassword;
        private String newPassword;

        @JsonAnySetter
        public void rejectUnknown(String key, Object value) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid request");
        }
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = false)
    public static class ForgotPasswordRequest {
        private String email;

        @JsonAnySetter
        public void rejectUnknown(String key, Object value) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid request");
        }
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = false)
    public static class ResetPasswordRequest {
        private String email;
        private String otp;
        private String newPassword;

        @JsonAnySetter
        public void rejectUnknown(String key, Object value) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid request");
        }
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = false)
    public static class VerifyEmailRequest {
        private String email;

        @JsonAnySetter
        public void rejectUnknown(String key, Object value) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid request");
        }
    }
}
