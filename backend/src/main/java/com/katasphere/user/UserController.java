package com.katasphere.user;

import com.katasphere.auth.AuthService;
import com.katasphere.common.ApiResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    private final AuthService authService;
    private final UserRepository userRepository;
    private final UserDashboardService userDashboardService;
    private final boolean billingDemoModeEnabled;

    public UserController(
        AuthService authService,
        UserRepository userRepository,
        UserDashboardService userDashboardService,
        @org.springframework.beans.factory.annotation.Value("${katasphere.billing.demo-mode-enabled:true}") boolean billingDemoModeEnabled
    ) {
        this.authService = authService;
        this.userRepository = userRepository;
        this.userDashboardService = userDashboardService;
        this.billingDemoModeEnabled = billingDemoModeEnabled;
    }

    @GetMapping("/me")
    public ResponseEntity<ApiResponse<UserDto>> getProfile(HttpServletRequest request) {
        UUID userId = resolveUserId(request);
        if (userId == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiResponse.error("Authentication required"));
        }

        try {
            UserDto user = authService.getUserById(userId);
            return ResponseEntity.ok(ApiResponse.ok("Profile retrieved", user));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiResponse.error("Session expired"));
        }
    }

    @GetMapping("/me/dashboard")
    public ResponseEntity<ApiResponse<UserDashboardDto>> getDashboard(HttpServletRequest request) {
        UUID userId = resolveUserId(request);
        if (userId == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiResponse.error("Authentication required"));
        }

        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiResponse.error("User not found or session expired"));
        }

        UserDashboardDto dashboard = userDashboardService.getUserDashboard(user);
        return ResponseEntity.ok(ApiResponse.ok("User dashboard retrieved", dashboard));
    }

    @PostMapping("/upgrade-premium")
    public ResponseEntity<ApiResponse<UserDto>> upgradeToPremium(HttpServletRequest request) {
        if (!billingDemoModeEnabled) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.error("Direct plan self-upgrade is disabled in production. Complete payment via verified checkout."));
        }
        UUID userId = resolveUserId(request);
        if (userId == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiResponse.error("Authentication required to upgrade to Premium"));
        }

        User user = userRepository.findById(userId)
            .orElseThrow(() -> new IllegalArgumentException("User not found"));

        user.setPremium(true);
        user.setPremiumPurchasedAt(java.time.Instant.now());
        if ("USER".equalsIgnoreCase(user.getRole())) {
            user.setRole("PREMIUM");
        }
        user = userRepository.save(user);

        return ResponseEntity.ok(ApiResponse.ok("Successfully upgraded to Katasphere Pro / Premium!", UserDto.fromEntity(user)));
    }

    @PostMapping("/toggle-premium")
    public ResponseEntity<ApiResponse<UserDto>> togglePremium(HttpServletRequest request) {
        if (!billingDemoModeEnabled) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.error("Demo subscription toggling is disabled in production."));
        }
        UUID userId = resolveUserId(request);
        if (userId == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiResponse.error("Authentication required"));
        }

        User user = userRepository.findById(userId)
            .orElseThrow(() -> new IllegalArgumentException("User not found"));

        boolean currentlyPremium = user.isPremium() || "PREMIUM".equalsIgnoreCase(user.getRole());
        if (currentlyPremium) {
            user.setPremium(false);
            user.setPremiumPurchasedAt(null);
            if ("PREMIUM".equalsIgnoreCase(user.getRole())) {
                user.setRole(user.getCollegeId() != null ? "COLLEGE_STUDENT" : "USER");
            }
        } else {
            user.setPremium(true);
            user.setPremiumPurchasedAt(java.time.Instant.now());
            if ("USER".equalsIgnoreCase(user.getRole())) {
                user.setRole("PREMIUM");
            }
        }
        user = userRepository.save(user);

        return ResponseEntity.ok(ApiResponse.ok("Subscription status toggled", UserDto.fromEntity(user)));
    }

    private UUID resolveUserId(HttpServletRequest request) {
        Object attr = request.getAttribute("USER_ID");
        if (attr instanceof UUID uuid) {
            return uuid;
        }
        HttpSession session = request.getSession(false);
        if (session != null && session.getAttribute("USER_ID") != null) {
            return (UUID) session.getAttribute("USER_ID");
        }
        return null;
    }
}
