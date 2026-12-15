package com.katasphere.auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

public final class AuthDtos {

    private AuthDtos() {}

    public record SendOtpRequest(
        @NotBlank(message = "Email is required")
        @Email(message = "Please provide a valid email address")
        String email,

        /** "REGISTER" or "LOGIN" */
        @NotBlank(message = "OTP purpose is required")
        String purpose
    ) {}

    public record SendOtpResponse(
        String email,
        String purpose,
        int expiresInSeconds,
        String deliveryChannel,
        String notice,
        /** Only populated in non-SMTP dev/fallback mode so local testing works immediately. Null when real email is delivered. */
        String devOtp
    ) {}

    public record OtpLoginRequest(
        @NotBlank(message = "Email is required")
        @Email(message = "Please provide a valid email address")
        String email,

        @NotBlank(message = "6-digit OTP is required")
        @Pattern(regexp = "^\\d{6}$", message = "OTP must be a 6-digit numeric code")
        String otp,

        Boolean rememberMe
    ) {}

    public record GoogleAuthRequest(
        /** Supabase OAuth access token (from supabase.auth.signInWithOAuth({ provider: 'google' })) */
        String supabaseAccessToken,

        /** Direct Google ID token (from Google Identity Services) */
        String idToken,

        /** Direct Google OAuth2 access token */
        String googleAccessToken
    ) {}
}
