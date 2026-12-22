package com.katasphere.problem;

import com.katasphere.auth.CurrentUserResolver;
import com.katasphere.auth.PowerUserInitializer;
import com.katasphere.common.ApiResponse;
import com.katasphere.problem.dto.CreateProblemRequest;
import com.katasphere.user.User;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/admin/problems")
public class ProblemAdminController {

    private final ProblemAdminService problemAdminService;
    private final CurrentUserResolver currentUserResolver;

    @Value("${katasphere.admin.api-key:${KATASPHERE_ADMIN_KEY:}}")
    private String configuredAdminKey;

    public ProblemAdminController(ProblemAdminService problemAdminService, CurrentUserResolver currentUserResolver) {
        this.problemAdminService = problemAdminService;
        this.currentUserResolver = currentUserResolver;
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
        @Valid @RequestBody List<@Valid CreateProblemRequest> requests,
        HttpServletRequest httpRequest
    ) {
        if (!isAuthorizedPowerUser(httpRequest)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.error("Access denied. Only the Platform Power User can import challenges."));
        }
        if (requests == null || requests.isEmpty()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.error("Batch import list cannot be empty."));
        }
        if (requests.size() > 100) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.error("Batch import is capped at 100 problems per request."));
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

        User user = currentUserResolver.resolveUser(request);
        if (user != null) {
            return currentUserResolver.isPowerUser(user);
        }

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated()) {
            boolean isPowerRole = auth.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_POWER_USER"));
            boolean isOwnerEmail = PowerUserInitializer.POWER_USER_EMAIL.equalsIgnoreCase(auth.getName());
            return isPowerRole || isOwnerEmail;
        }

        return false;
    }
}
