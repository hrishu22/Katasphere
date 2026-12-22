package com.katasphere.college;

import com.katasphere.auth.CurrentUserResolver;
import com.katasphere.college.CollegeDtos.*;
import com.katasphere.common.ApiResponse;
import com.katasphere.user.User;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/colleges")
public class CollegeController {

    private final CollegeService collegeService;
    private final CurrentUserResolver currentUserResolver;
    private final boolean billingDemoModeEnabled;

    public CollegeController(
        CollegeService collegeService,
        CurrentUserResolver currentUserResolver,
        @org.springframework.beans.factory.annotation.Value("${katasphere.billing.demo-mode-enabled:true}") boolean billingDemoModeEnabled
    ) {
        this.collegeService = collegeService;
        this.currentUserResolver = currentUserResolver;
        this.billingDemoModeEnabled = billingDemoModeEnabled;
    }

    /** Public/student autocomplete directory of registered colleges with their College Unique IDs. */
    @GetMapping("/suggestions")
    public ResponseEntity<ApiResponse<List<CollegeSuggestionDto>>> suggestions(
        @RequestParam(name = "q", required = false) String query
    ) {
        return ResponseEntity.ok(
            ApiResponse.ok("College suggestions retrieved", collegeService.getSuggestions(query))
        );
    }

    /** Catalog of College Examination Plans (3/month, 6/month, 20/year) and top-up rates in INR. */
    @GetMapping("/plans")
    public ResponseEntity<ApiResponse<List<CollegePlanOptionDto>>> plans() {
        return ResponseEntity.ok(
            ApiResponse.ok("College examination plans retrieved", collegeService.getPlanCatalog())
        );
    }

    /** Navbar/profile: is this user a college admin, a linked student, or neither? */
    @GetMapping("/me/context")
    public ResponseEntity<ApiResponse<CollegeContextDto>> context(HttpServletRequest request) {
        User user = resolveCurrentUser(request);
        if (user == null) return unauthorized();
        return ResponseEntity.ok(ApiResponse.ok("College context retrieved", collegeService.getContext(user)));
    }

    /**
     * Dedicated College Admin Dashboard: strictly scoped to the signed-in admin's own college.
     * Returns all college metrics, student participation details, contest rankings/results,
     * and anti-cheat violation logs (who cheated, in which contest, and tab switch counts).
     */
    @GetMapping("/mine/dashboard")
    public ResponseEntity<ApiResponse<CollegeAdminDashboardDto>> adminDashboard(HttpServletRequest request) {
        User user = resolveCurrentUser(request);
        if (user == null) return unauthorized();
        try {
            return ResponseEntity.ok(
                ApiResponse.ok("College admin dashboard retrieved", collegeService.getAdminDashboard(user))
            );
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(ApiResponse.error(e.getMessage()));
        }
    }

    /** Register a new college; caller becomes its admin. */
    @PostMapping
    public ResponseEntity<ApiResponse<CollegeAdminDto>> register(
        @Valid @RequestBody RegisterCollegeRequest req, HttpServletRequest request
    ) {
        User user = resolveCurrentUser(request);
        if (user == null) return unauthorized();
        try {
            return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.ok("College registered successfully", collegeService.register(user, req)));
        } catch (IllegalStateException | IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(ApiResponse.error(e.getMessage()));
        }
    }

    /** Admin edits/adds college details. */
    @PutMapping("/mine")
    public ResponseEntity<ApiResponse<CollegeAdminDto>> update(
        @Valid @RequestBody RegisterCollegeRequest req, HttpServletRequest request
    ) {
        User user = resolveCurrentUser(request);
        if (user == null) return unauthorized();
        try {
            return ResponseEntity.ok(ApiResponse.ok("College updated", collegeService.update(user, req)));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(ApiResponse.error(e.getMessage()));
        }
    }

    /** Admin chooses or extends a College Examination Plan (3/month, 6/month, 20/year). */
    @PostMapping("/mine/plan")
    public ResponseEntity<ApiResponse<CollegeAdminDto>> selectOrExtendPlan(
        @Valid @RequestBody SelectCollegePlanRequest req, HttpServletRequest request
    ) {
        if (!billingDemoModeEnabled) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(
                ApiResponse.error("Direct self-service plan activation is disabled in production. Complete payment via verified checkout.")
            );
        }
        User user = resolveCurrentUser(request);
        if (user == null) return unauthorized();
        try {
            return ResponseEntity.ok(
                ApiResponse.ok("College examination plan activated!", collegeService.selectOrExtendPlan(user, req))
            );
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiResponse.error(e.getMessage()));
        }
    }

    /** Admin purchases additional contests to add to their existing plan quota. */
    @PostMapping("/mine/topup-contests")
    public ResponseEntity<ApiResponse<CollegeAdminDto>> topUpContests(
        @Valid @RequestBody TopUpContestsRequest req, HttpServletRequest request
    ) {
        if (!billingDemoModeEnabled) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(
                ApiResponse.error("Direct demo contest top-up is disabled in production. Complete payment via verified checkout.")
            );
        }
        User user = resolveCurrentUser(request);
        if (user == null) return unauthorized();
        try {
            return ResponseEntity.ok(
                ApiResponse.ok("Additional contests added to your college quota!", collegeService.topUpContests(user, req))
            );
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiResponse.error(e.getMessage()));
        }
    }

    /** Student links profile to a college using name + College Unique ID. */
    @PutMapping("/me/link")
    public ResponseEntity<ApiResponse<StudentCollegeDto>> link(
        @Valid @RequestBody LinkCollegeRequest req, HttpServletRequest request
    ) {
        User user = resolveCurrentUser(request);
        if (user == null) return unauthorized();
        try {
            return ResponseEntity.ok(ApiResponse.ok("College linked to your profile", collegeService.linkStudent(user, req)));
        } catch (IllegalStateException | IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiResponse.error(e.getMessage()));
        }
    }

    /** Student disassociates / removes their currently linked school or college. */
    @DeleteMapping("/me/link")
    public ResponseEntity<ApiResponse<Void>> unlink(HttpServletRequest request) {
        User user = resolveCurrentUser(request);
        if (user == null) return unauthorized();
        try {
            collegeService.unlinkStudent(user);
            return ResponseEntity.ok(ApiResponse.ok("School/college association removed successfully", null));
        } catch (IllegalStateException | IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiResponse.error(e.getMessage()));
        }
    }

    /** Student: upcoming / live / past exams with own score and rank. */
    @GetMapping("/me/exams")
    public ResponseEntity<ApiResponse<StudentExamDashboardDto>> exams(HttpServletRequest request) {
        User user = resolveCurrentUser(request);
        if (user == null) return unauthorized();
        return ResponseEntity.ok(ApiResponse.ok("Exam dashboard retrieved", collegeService.getStudentExamDashboard(user)));
    }

    private <T> ResponseEntity<ApiResponse<T>> unauthorized() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(ApiResponse.error("Authentication required"));
    }

    private User resolveCurrentUser(HttpServletRequest request) {
        return currentUserResolver.resolveUser(request);
    }
}
