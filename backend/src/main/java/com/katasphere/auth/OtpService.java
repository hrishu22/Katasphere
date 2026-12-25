package com.katasphere.auth;

import com.katasphere.user.UserRepository;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

@Service
public class OtpService {

    private static final int OTP_EXPIRY_MINUTES = 5;
    private static final int RESEND_COOLDOWN_SECONDS = 25;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final EmailOtpRepository emailOtpRepository;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final EmailService emailService;
    private final Environment environment;

    public OtpService(
        EmailOtpRepository emailOtpRepository,
        UserRepository userRepository,
        PasswordEncoder passwordEncoder,
        EmailService emailService,
        Environment environment
    ) {
        this.emailOtpRepository = emailOtpRepository;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.emailService = emailService;
        this.environment = environment;
    }

    @Transactional
    public AuthDtos.SendOtpResponse sendOtp(String rawEmail, String rawPurpose) {
        if (rawEmail == null || rawEmail.isBlank()) {
            throw new IllegalArgumentException("Email address is required");
        }
        String normalizedEmail = rawEmail.toLowerCase().trim();
        String purpose = normalizePurpose(rawPurpose);

        if ("REGISTER".equals(purpose)) {
            if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
                throw new IllegalArgumentException("An account with this email already exists. Please sign in instead.");
            }
        } else if ("LOGIN".equals(purpose)) {
            if (!userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
                throw new IllegalArgumentException("No account found with this email. Please register first.");
            }
        }

        // Prevent rapid resend spam
        Optional<EmailOtp> latest = emailOtpRepository
            .findTopByEmailIgnoreCaseAndPurposeOrderByCreatedAtDesc(normalizedEmail, purpose);
        if (latest.isPresent() && !latest.get().isVerified()) {
            long secondsSinceLast = Duration.between(latest.get().getCreatedAt(), Instant.now()).getSeconds();
            if (secondsSinceLast < RESEND_COOLDOWN_SECONDS) {
                long wait = RESEND_COOLDOWN_SECONDS - secondsSinceLast;
                throw new IllegalArgumentException("Please wait " + wait + "s before requesting another OTP.");
            }
        }

        String code = String.format("%06d", SECURE_RANDOM.nextInt(1_000_000));
        String otpHash = passwordEncoder.encode(code);
        Instant expiresAt = Instant.now().plus(Duration.ofMinutes(OTP_EXPIRY_MINUTES));

        EmailOtp record = new EmailOtp(normalizedEmail, otpHash, purpose, expiresAt);
        emailOtpRepository.save(record);

        EmailService.DeliveryResult delivery = emailService.sendOtpEmail(
            normalizedEmail,
            code,
            purpose,
            OTP_EXPIRY_MINUTES
        );

        boolean allowDevPreview = environment.acceptsProfiles(Profiles.of("local", "test"));
        if (!delivery.sentExternally() && !allowDevPreview) {
            throw new IllegalStateException(
                "Email delivery service is not configured on the server. Please contact support or configure RESEND_API_KEY / SMTP credentials."
            );
        }

        return new AuthDtos.SendOtpResponse(
            normalizedEmail,
            purpose,
            OTP_EXPIRY_MINUTES * 60,
            delivery.channel(),
            delivery.notice(),
            (delivery.sentExternally() || !allowDevPreview) ? null : code
        );
    }

    /** Periodically purge expired OTP records so email_otps stays compact. */
    @Scheduled(cron = "0 0 * * * *")
    @Transactional
    public void purgeExpiredOtps() {
        emailOtpRepository.deleteByExpiresAtBefore(Instant.now().minus(Duration.ofHours(1)));
    }

    @Transactional(noRollbackFor = IllegalArgumentException.class)
    public void verifyAndConsumeOtp(String rawEmail, String rawOtp, String rawPurpose) {
        if (rawEmail == null || rawEmail.isBlank()) {
            throw new IllegalArgumentException("Email is required for OTP verification");
        }
        if (rawOtp == null || rawOtp.trim().isEmpty()) {
            throw new IllegalArgumentException("Please enter the 6-digit verification OTP sent to your email");
        }

        String normalizedEmail = rawEmail.toLowerCase().trim();
        String purpose = normalizePurpose(rawPurpose);
        String otp = rawOtp.trim();

        // Acquire pessimistic write lock on latest OTP row so concurrent requests cannot bypass maxAttempts or replay an OTP
        var locked = emailOtpRepository.findLatestForUpdate(normalizedEmail, purpose, PageRequest.of(0, 1));
        if (locked.isEmpty()) {
            throw new IllegalArgumentException("No verification OTP found for this email. Please request a new OTP.");
        }
        EmailOtp record = locked.get(0);

        if (record.isVerified()) {
            throw new IllegalArgumentException("This OTP has already been used. Please request a new OTP.");
        }

        if (Instant.now().isAfter(record.getExpiresAt())) {
            throw new IllegalArgumentException("Your OTP has expired. Please request a new verification code.");
        }

        if (record.getAttempts() >= record.getMaxAttempts()) {
            throw new IllegalArgumentException("Too many incorrect OTP attempts. Please request a new OTP.");
        }

        if (!passwordEncoder.matches(otp, record.getOtpHash())) {
            record.setAttempts(record.getAttempts() + 1);
            emailOtpRepository.save(record);
            int remaining = Math.max(0, record.getMaxAttempts() - record.getAttempts());
            throw new IllegalArgumentException(
                remaining > 0
                    ? "Invalid OTP. Please check the 6-digit code sent to your email (" + remaining + " attempts left)."
                    : "Invalid OTP. Maximum attempts reached — please request a new OTP."
            );
        }

        record.setVerified(true);
        emailOtpRepository.save(record);
    }

    private String normalizePurpose(String rawPurpose) {
        if (rawPurpose == null) return "REGISTER";
        String upper = rawPurpose.trim().toUpperCase();
        if ("LOGIN".equals(upper)) return "LOGIN";
        if ("REGISTER".equals(upper)) return "REGISTER";
        throw new IllegalArgumentException("Unsupported OTP purpose: " + rawPurpose);
    }
}
