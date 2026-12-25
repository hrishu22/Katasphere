package com.katasphere.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

@Service
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);

    public record DeliveryResult(String channel, boolean sentExternally, String notice) {}

    private final JavaMailSender mailSender;
    private final ObjectMapper objectMapper;
    private final Environment environment;
    private final HttpClient httpClient;

    @Value("${spring.mail.username:}")
    private String smtpUsername;

    @Value("${spring.mail.password:}")
    private String smtpPassword;

    @Value("${katasphere.mail.from:no-reply@katasphere.io}")
    private String fromAddress;

    @Value("${katasphere.mail.resend-api-key:}")
    private String resendApiKey;

    public EmailService(
        ObjectProvider<JavaMailSender> mailSenderProvider,
        ObjectMapper objectMapper,
        Environment environment
    ) {
        this.mailSender = mailSenderProvider.getIfAvailable();
        this.objectMapper = objectMapper;
        this.environment = environment;
        this.httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(6))
            .build();
    }

    public DeliveryResult sendOtpEmail(String recipientEmail, String otp, String purpose, int expiresMinutes) {
        String actionLabel = "REGISTER".equalsIgnoreCase(purpose)
            ? "Complete Your Katasphere Registration"
            : "Sign In to Katasphere";

        String subject = "Katasphere Verification Code: " + otp;
        String htmlBody = buildOtpHtml(otp, actionLabel, expiresMinutes);

        // 1. Try Resend HTTP API first if configured (reliable on cloud PaaS like Render where SMTP ports may be blocked)
        if (resendApiKey != null && !resendApiKey.isBlank()) {
            try {
                boolean sent = sendViaResend(recipientEmail, subject, htmlBody);
                if (sent) {
                    log.info("Sent {} OTP email to {} via Resend API", purpose, recipientEmail);
                    return new DeliveryResult("EMAIL_RESEND", true, "A 6-digit verification OTP has been sent to " + recipientEmail);
                }
            } catch (Exception e) {
                log.error("Resend API email delivery failed for {}: {}", recipientEmail, e.getMessage());
            }
        }

        // 2. Try Spring JavaMailSender (SMTP) if configured
        if (mailSender != null && smtpUsername != null && !smtpUsername.isBlank()
            && smtpPassword != null && !smtpPassword.isBlank()) {
            try {
                MimeMessage message = mailSender.createMimeMessage();
                MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
                String effectiveFrom = (fromAddress != null && !fromAddress.isBlank()) ? fromAddress : smtpUsername;
                helper.setFrom(effectiveFrom);
                helper.setTo(recipientEmail);
                helper.setSubject(subject);
                helper.setText(htmlBody, true);
                mailSender.send(message);
                log.info("Sent {} OTP email to {} via SMTP", purpose, recipientEmail);
                return new DeliveryResult("EMAIL_SMTP", true, "A 6-digit verification OTP has been sent to " + recipientEmail);
            } catch (Exception e) {
                log.error("SMTP email delivery failed for {}: {}", recipientEmail, e.getMessage());
            }
        }

        // 3. Fallback when SMTP/Resend credentials are not configured yet
        // Never print plaintext OTP codes into production logs!
        if (environment.acceptsProfiles(Profiles.of("local", "test"))) {
            log.warn("[LOCAL/TEST EMAIL OTP PREVIEW] recipient={} purpose={} otp={} expires={}m",
                recipientEmail, purpose, otp, expiresMinutes);
        } else {
            log.error("OTP email delivery failed for purpose={} because no external mail provider succeeded.", purpose);
        }

        return new DeliveryResult(
            "DEV_PREVIEW",
            false,
            "Email delivery provider is not configured on this server."
        );
    }

    private boolean sendViaResend(String to, String subject, String html) throws Exception {
        String effectiveFrom = (fromAddress != null && !fromAddress.isBlank() && !fromAddress.endsWith("@katasphere.io"))
            ? fromAddress
            : "Katasphere <onboarding@resend.dev>";

        Map<String, Object> payload = Map.of(
            "from", effectiveFrom,
            "to", List.of(to),
            "subject", subject,
            "html", html
        );

        HttpRequest request = HttpRequest.newBuilder()
            .uri(URI.create("https://api.resend.com/emails"))
            .timeout(Duration.ofSeconds(10))
            .header("Authorization", "Bearer " + resendApiKey.trim())
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload)))
            .build();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() >= 200 && response.statusCode() < 300) {
            return true;
        }
        log.warn("Resend API email delivery rejected with HTTP {}", response.statusCode());
        return false;
    }

    private String buildOtpHtml(String otp, String actionLabel, int expiresMinutes) {
        return """
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #0f172a; color: #f8fafc; border-radius: 16px;">
              <div style="text-align: center; margin-bottom: 20px;">
                <span style="display: inline-block; padding: 6px 14px; border-radius: 999px; background: rgba(99,102,241,0.18); color: #818cf8; font-weight: 700; font-size: 12px; letter-spacing: 0.08em;">KATASPHERE</span>
                <h2 style="margin: 14px 0 6px; font-size: 20px; color: #ffffff;">%s</h2>
                <p style="margin: 0; font-size: 13px; color: #94a3b8;">Enter the 6-digit verification code below to continue.</p>
              </div>
              <div style="text-align: center; padding: 22px; margin: 20px 0; background: #1e293b; border: 1px solid #334155; border-radius: 12px;">
                <div style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 34px; font-weight: 800; letter-spacing: 10px; color: #38bdf8;">%s</div>
              </div>
              <p style="font-size: 12px; color: #94a3b8; text-align: center; margin: 0;">
                This code expires in <strong>%d minutes</strong>. If you did not request this code, you can safely ignore this email.
              </p>
            </div>
            """.formatted(actionLabel, otp, expiresMinutes);
    }
}
