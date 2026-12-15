package com.katasphere.problem;

import com.katasphere.common.ApiResponse;
import com.katasphere.problem.dto.CreateProblemRequest;
import com.katasphere.user.User;
import com.katasphere.user.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/admin/problems")
public class ProblemAdminController {

    private final ProblemAdminService problemAdminService;
    private final UserRepository userRepository;

    @Value("${katasphere.admin.api-key:${KATASPHERE_ADMIN_KEY:}}")
    private String configuredAdminKey;

    public ProblemAdminController(ProblemAdminService problemAdminService, UserRepository userRepository) {
        this.problemAdminService = problemAdminService;
        this.userRepository = userRepository;
    }

    @PostMapping
    public ResponseEntity<ApiResponse<ProblemDetailDto>> createOrUpdateProblem(
        @Valid @RequestBody CreateProblemRequest request,
        HttpServletRequest httpRequest
    ) {
        if (!isAuthorizedPowerUser(httpRequest)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.error("Access denied. Only the Platform Power User can add or modify challenges."));
        }

        ProblemDetailDto problem = problemAdminService.createOrUpdateProblem(request);
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(ApiResponse.ok("Problem saved successfully", problem));
    }

    @PostMapping("/batch")
    public ResponseEntity<ApiResponse<List<ProblemDetailDto>>> importBatch(
        @RequestBody List<CreateProblemRequest> requests,
        HttpServletRequest httpRequest
    ) {
        if (!isAuthorizedPowerUser(httpRequest)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.error("Access denied. Only the Platform Power User can import challenges."));
        }

        List<ProblemDetailDto> problems = problemAdminService.importProblemsBatch(requests);
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(ApiResponse.ok(problems.size() + " problems imported successfully", problems));
    }

    private boolean isAuthorizedPowerUser(HttpServletRequest request) {
        String adminKey = request.getHeader("X-Admin-Key");
        if (configuredAdminKey != null && !configuredAdminKey.isBlank()
            && adminKey != null && !adminKey.isBlank()
            && java.security.MessageDigest.isEqual(
                adminKey.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                configuredAdminKey.getBytes(java.nio.charset.StandardCharsets.UTF_8)
            )) {
            return true;
        }

        UUID userId = null;
        Object attrUserId = request.getAttribute("USER_ID");
        if (attrUserId instanceof UUID uuid) {
            userId = uuid;
        } else {
            HttpSession session = request.getSession(false);
            if (session != null && session.getAttribute("USER_ID") != null) {
                userId = (UUID) session.getAttribute("USER_ID");
            }
        }

        if (userId != null) {
            User user = userRepository.findById(userId).orElse(null);
            if (user != null) {
                return "POWER_USER".equalsIgnoreCase(user.getRole())
                    || "hrishu22@gmail.com".equalsIgnoreCase(user.getEmail());
            }
        }

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated()) {
            boolean isPowerRole = auth.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_POWER_USER"));
            boolean isOwnerEmail = "hrishu22@gmail.com".equalsIgnoreCase(auth.getName());
            return isPowerRole || isOwnerEmail;
        }

        return false;
    }
}
