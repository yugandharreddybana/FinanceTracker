package com.financetracker.dto;

import com.financetracker.model.AppUser;
import com.financetracker.model.PlanTier;
import lombok.Builder;
import lombok.Value;

/** Browser-facing user payload. Never includes passwordHash or salt. */
@Value
@Builder
public class AuthUserDto {
    String uid;
    String email;
    String name;
    Boolean emailVerified;
    PlanTier planTier;

    public static AuthUserDto from(AppUser user) {
        return AuthUserDto.builder()
                .uid(user.getId())
                .email(user.getEmail())
                .name(user.getDisplayName() != null ? user.getDisplayName() : "")
                .emailVerified(user.getEmailVerified())
                .planTier(user.getPlanTier())
                .build();
    }
}
