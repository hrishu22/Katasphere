package com.katasphere.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.katasphere.college.CollegeDtos.LinkCollegeRequest;
import com.katasphere.college.CollegeDtos.RegisterCollegeRequest;
import com.katasphere.college.CollegeRepository;
import com.katasphere.college.CollegeService;
import com.katasphere.user.User;
import com.katasphere.user.UserDto;
import com.katasphere.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final UserRepository userRepository;
    private final AuthIdentityRepository authIdentityRepository;
    private final PasswordEncoder passwordEncoder;
    private final CollegeService collegeService;
    private final CollegeRepository collegeRepository;
    private final OtpService otpService;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    @Value("${katasphere.auth.supabase-url:https://sryqhvyyhgzkzxjexwlm.supabase.co}")
    private String supabaseUrl;

    @Value("${katasphere.auth.supabase-anon-key:}")
    private String supabaseAnonKey;

    @Value("${katasphere.auth.google-client-id:}")
    private String googleClientId;

    public AuthService(
        UserRepository userRepository,
        AuthIdentityRepository authIdentityRepository,
        PasswordEncoder passwordEncoder,
        CollegeService collegeService,
        CollegeRepository collegeRepository,
        OtpService otpService,
        ObjectMapper objectMapper
    ) {
        this.userRepository = userRepository;
        this.authIdentityRepository = authIdentityRepository;
        this.passwordEncoder = passwordEncoder;
        this.collegeService = collegeService;
        this.collegeRepository = collegeRepository;
        this.otpService = otpService;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .build();
    }

    @Transactional
    public UserDto register(RegisterRequest request) {
        String normalizedEmail = request.email().toLowerCase().trim();

        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new IllegalArgumentException("An account with this email already exists");
        }

        boolean isCollegeAdmin = "COLLEGE_ADMIN".equalsIgnoreCase(request.accountType());
        boolean isCollegeStudent = "COLLEGE_STUDENT".equalsIgnoreCase(request.accountType())
            || "STUDENT".equalsIgnoreCase(request.accountType());

        if (isCollegeAdmin) {
            if (request.collegeName() == null || request.collegeName().isBlank()) {
                throw new IllegalArgumentException("College name is required when registering to create contests");
            }
        } else if (isCollegeStudent) {
            if (request.collegeCode() == null || request.collegeCode().isBlank()) {
                throw new IllegalArgumentException("College Unique ID is mandatory for student registration");
            }
            if (request.rollNumber() == null || request.rollNumber().isBlank()) {
                throw new IllegalArgumentException("Roll number / Student ID is mandatory for student registration");
            }
            if (request.tenureEndYear() == null) {
                throw new IllegalArgumentException("Tenure / Passing Year is mandatory for student registration");
            }
        }

        // Strict Email OTP Verification: user is ONLY registered if the 6-digit OTP matches
        otpService.verifyAndConsumeOtp(normalizedEmail, request.otp(), "REGISTER");

        User user = new User(request.name().trim(), normalizedEmail, null);
        user.setPremium(false);
        user.setPremiumPurchasedAt(null);
        if (PowerUserInitializer.POWER_USER_EMAIL.equalsIgnoreCase(normalizedEmail)) {
            user.setRole("POWER_USER");
        } else if (isCollegeAdmin) {
            user.setRole("COLLEGE_ADMIN");
        } else if (isCollegeStudent) {
            user.setRole("COLLEGE_STUDENT");
        } else {
            user.setRole("USER");
        }
        user = userRepository.save(user);

        String passwordHash = passwordEncoder.encode(request.password());
        AuthIdentity authIdentity = new AuthIdentity(user, "LOCAL", null, passwordHash);
        authIdentityRepository.save(authIdentity);

        if (isCollegeAdmin) {
            String officialEmail = (request.officialCollegeEmail() != null && !request.officialCollegeEmail().isBlank())
                ? request.officialCollegeEmail().trim()
                : normalizedEmail;
            collegeService.register(user, new RegisterCollegeRequest(
                request.collegeName().trim(),
                officialEmail,
                request.expectedStudents(),
                request.department(),
                null, null, null, null, null, "India"
            ));
        } else if (isCollegeStudent || (request.collegeCode() != null && !request.collegeCode().isBlank())) {
            Integer startYear = request.tenureStartYear() != null
                ? request.tenureStartYear()
                : java.time.Year.now().getValue() - 2;
            Integer endYear = request.tenureEndYear() != null
                ? request.tenureEndYear()
                : java.time.Year.now().getValue() + 2;
            collegeService.linkStudent(user, new LinkCollegeRequest(
                request.collegeName() != null ? request.collegeName().trim() : null,
                request.collegeCode() != null ? request.collegeCode().trim() : "",
                request.rollNumber(),
                startYear,
                endYear
            ));
        }

        return UserDto.fromEntity(user);
    }

    @Transactional
    public UserDto authenticate(LoginRequest request) {
        String normalizedEmail = request.email().toLowerCase().trim();

        User user = userRepository.findByEmailIgnoreCase(normalizedEmail)
            .orElseThrow(() -> new IllegalArgumentException("Invalid email or password"));

        AuthIdentity authIdentity = authIdentityRepository.findByUserAndProvider(user, "LOCAL")
            .orElseThrow(() -> new IllegalArgumentException("Invalid email or password"));

        if (!passwordEncoder.matches(request.password(), authIdentity.getPasswordHash())) {
            throw new IllegalArgumentException("Invalid email or password");
        }

        user = reconcileUserRole(user, normalizedEmail);
        return UserDto.fromEntity(user);
    }

    @Transactional
    public UserDto authenticateWithOtp(AuthDtos.OtpLoginRequest request) {
        String normalizedEmail = request.email().toLowerCase().trim();

        User user = userRepository.findByEmailIgnoreCase(normalizedEmail)
            .orElseThrow(() -> new IllegalArgumentException("Invalid email or verification code"));

        otpService.verifyAndConsumeOtp(normalizedEmail, request.otp(), "LOGIN");

        user = reconcileUserRole(user, normalizedEmail);
        return UserDto.fromEntity(user);
    }

    @Transactional
    public UserDto authenticateWithGoogle(AuthDtos.GoogleAuthRequest request) {
        VerifiedGoogleProfile profile = verifyGoogleToken(request);
        String normalizedEmail = profile.email().toLowerCase().trim();

        Optional<AuthIdentity> existingGoogleIdentity = (profile.providerSubject() != null && !profile.providerSubject().isBlank())
            ? authIdentityRepository.findByProviderAndProviderSubject("GOOGLE", profile.providerSubject())
            : Optional.empty();

        User user;
        if (existingGoogleIdentity.isPresent()) {
            user = existingGoogleIdentity.get().getUser();
            if ((user.getAvatarUrl() == null || user.getAvatarUrl().isBlank()) && profile.avatarUrl() != null) {
                user.setAvatarUrl(profile.avatarUrl());
                user = userRepository.save(user);
            }
        } else {
            Optional<User> existingByEmail = userRepository.findByEmailIgnoreCase(normalizedEmail);
            if (existingByEmail.isPresent()) {
                user = existingByEmail.get();
                if ((user.getAvatarUrl() == null || user.getAvatarUrl().isBlank()) && profile.avatarUrl() != null) {
                    user.setAvatarUrl(profile.avatarUrl());
                    user = userRepository.save(user);
                }
            } else {
                String displayName = (profile.name() != null && !profile.name().isBlank())
                    ? profile.name().trim()
                    : normalizedEmail.substring(0, normalizedEmail.indexOf('@'));
                user = new User(displayName, normalizedEmail, profile.avatarUrl());
                user.setPremium(false);
                user.setPremiumPurchasedAt(null);
                user.setRole(PowerUserInitializer.POWER_USER_EMAIL.equalsIgnoreCase(normalizedEmail) ? "POWER_USER" : "USER");
                user = userRepository.save(user);
            }

            if (authIdentityRepository.findByUserAndProvider(user, "GOOGLE").isEmpty()) {
                AuthIdentity googleIdentity = new AuthIdentity(user, "GOOGLE", profile.providerSubject(), null);
                authIdentityRepository.save(googleIdentity);
            }
        }

        user = reconcileUserRole(user, normalizedEmail);
        return UserDto.fromEntity(user);
    }

    private User reconcileUserRole(User user, String normalizedEmail) {
        if (PowerUserInitializer.POWER_USER_EMAIL.equalsIgnoreCase(normalizedEmail)) {
            if (!"POWER_USER".equalsIgnoreCase(user.getRole())) {
                user.setRole("POWER_USER");
                user = userRepository.save(user);
            }
        } else {
            boolean ownsCollege = collegeRepository.findByAdminUserId(user.getId()).isPresent();
            if (ownsCollege && !"COLLEGE_ADMIN".equalsIgnoreCase(user.getRole()) && !"ADMIN".equalsIgnoreCase(user.getRole())) {
                user.setRole("COLLEGE_ADMIN");
                user = userRepository.save(user);
            } else if (!ownsCollege && user.getCollegeId() != null && "USER".equalsIgnoreCase(user.getRole())) {
                user.setRole("COLLEGE_STUDENT");
                user = userRepository.save(user);
            }
        }
        return user;
    }

    private record VerifiedGoogleProfile(String providerSubject, String email, String name, String avatarUrl) {}

    private VerifiedGoogleProfile verifyGoogleToken(AuthDtos.GoogleAuthRequest request) {
        if (request == null) {
            throw new IllegalArgumentException("Google authentication payload is required");
        }

        // Path 1: Verify Google ID Token via Google's tokeninfo endpoint (requires configured client ID + verified email)
        if (request.idToken() != null && !request.idToken().isBlank()) {
            if (googleClientId == null || googleClientId.isBlank()) {
                throw new IllegalArgumentException("Direct Google ID token sign-in is not configured on this server.");
            }
            try {
                String encoded = URLEncoder.encode(request.idToken().trim(), StandardCharsets.UTF_8);
                HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://oauth2.googleapis.com/tokeninfo?id_token=" + encoded))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();
                HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() == 200) {
                    JsonNode node = objectMapper.readTree(res.body());
                    String email = node.path("email").asText("");
                    String aud = node.path("aud").asText("");
                    boolean emailVerified = node.path("email_verified").asBoolean(false)
                        || "true".equalsIgnoreCase(node.path("email_verified").asText(""));
                    if (!googleClientId.trim().equals(aud)) {
                        throw new IllegalArgumentException("Google ID token audience mismatch");
                    }
                    if (!emailVerified) {
                        throw new IllegalArgumentException("Google account email is not verified");
                    }
                    if (!email.isBlank()) {
                        String sub = node.path("sub").asText(email);
                        String name = node.path("name").asText("");
                        String picture = node.path("picture").asText(null);
                        return new VerifiedGoogleProfile(sub, email, name, picture);
                    }
                }
            } catch (IllegalArgumentException e) {
                throw e;
            } catch (Exception e) {
                log.warn("Google ID token verification failed: {}", e.getMessage());
            }
            throw new IllegalArgumentException("Invalid or expired Google ID token");
        }

        // Path 2: Verify Google OAuth2 access token audience via tokeninfo, then fetch verified email via userinfo
        if (request.googleAccessToken() != null && !request.googleAccessToken().isBlank()) {
            if (googleClientId == null || googleClientId.isBlank()) {
                throw new IllegalArgumentException("Direct Google access token sign-in is not configured on this server.");
            }
            try {
                String accessToken = request.googleAccessToken().trim();
                String encoded = URLEncoder.encode(accessToken, StandardCharsets.UTF_8);
                HttpRequest infoReq = HttpRequest.newBuilder()
                    .uri(URI.create("https://oauth2.googleapis.com/tokeninfo?access_token=" + encoded))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();
                HttpResponse<String> infoRes = httpClient.send(infoReq, HttpResponse.BodyHandlers.ofString());
                if (infoRes.statusCode() != 200) {
                    throw new IllegalArgumentException("Invalid or expired Google access token");
                }
                JsonNode infoNode = objectMapper.readTree(infoRes.body());
                String aud = infoNode.path("aud").asText("");
                String azp = infoNode.path("azp").asText("");
                String expectedClient = googleClientId.trim();
                if (!expectedClient.equals(aud) && !expectedClient.equals(azp)) {
                    throw new IllegalArgumentException("Google access token audience mismatch");
                }

                HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://www.googleapis.com/oauth2/v3/userinfo"))
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Bearer " + accessToken)
                    .GET()
                    .build();
                HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() == 200) {
                    JsonNode node = objectMapper.readTree(res.body());
                    String email = node.path("email").asText("");
                    boolean emailVerified = node.path("email_verified").asBoolean(false)
                        || "true".equalsIgnoreCase(node.path("email_verified").asText(""));
                    if (!emailVerified) {
                        throw new IllegalArgumentException("Google account email is not verified");
                    }
                    if (!email.isBlank()) {
                        String sub = node.path("sub").asText(email);
                        String name = node.path("name").asText("");
                        String picture = node.path("picture").asText(null);
                        return new VerifiedGoogleProfile(sub, email, name, picture);
                    }
                }
            } catch (IllegalArgumentException e) {
                throw e;
            } catch (Exception e) {
                log.warn("Google access token verification failed: {}", e.getMessage());
            }
            throw new IllegalArgumentException("Invalid or expired Google access token");
        }

        // Path 3: Verify Supabase OAuth session access token via Supabase Auth API (requires confirmed email)
        if (request.supabaseAccessToken() != null && !request.supabaseAccessToken().isBlank()) {
            try {
                String baseUrl = supabaseUrl.endsWith("/")
                    ? supabaseUrl.substring(0, supabaseUrl.length() - 1)
                    : supabaseUrl;

                HttpRequest.Builder builder = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + "/auth/v1/user"))
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Bearer " + request.supabaseAccessToken().trim())
                    .GET();
                if (supabaseAnonKey != null && !supabaseAnonKey.isBlank()) {
                    builder.header("apikey", supabaseAnonKey.trim());
                }

                HttpResponse<String> res = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() == 200) {
                    JsonNode node = objectMapper.readTree(res.body());
                    String email = node.path("email").asText("");
                    String emailConfirmedAt = node.path("email_confirmed_at").asText("");
                    String confirmedAt = node.path("confirmed_at").asText("");
                    if (emailConfirmedAt.isBlank() && confirmedAt.isBlank()) {
                        throw new IllegalArgumentException("Account email is not verified with identity provider");
                    }
                    if (!email.isBlank()) {
                        String sub = node.path("id").asText(email);
                        JsonNode meta = node.path("user_metadata");
                        String name = meta.path("full_name").asText(meta.path("name").asText(""));
                        String picture = meta.path("avatar_url").asText(meta.path("picture").asText(null));
                        return new VerifiedGoogleProfile(sub, email, name, picture);
                    }
                }
                log.warn("Supabase token verification rejected with HTTP {}", res.statusCode());
            } catch (IllegalArgumentException e) {
                throw e;
            } catch (Exception e) {
                log.warn("Supabase token verification failed: {}", e.getMessage());
            }
            throw new IllegalArgumentException("Could not verify Google sign-in session. Please try again.");
        }

        throw new IllegalArgumentException("Missing Google authentication token");
    }

    @Transactional(readOnly = true)
    public UserDto getUserById(UUID userId) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new IllegalArgumentException("User not found"));
        return UserDto.fromEntity(user);
    }
}
