package com.katasphere.college;

import com.katasphere.auth.CurrentUserResolver;
import com.katasphere.common.ApiResponse;
import com.katasphere.user.User;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/power-admin")
public class PowerAdminController {

    private final PowerAdminService powerAdminService;
    private final CurrentUserResolver currentUserResolver;

    public PowerAdminController(
        PowerAdminService powerAdminService,
        CurrentUserResolver currentUserResolver
    ) {
        this.powerAdminService = powerAdminService;
        this.currentUserResolver = currentUserResolver;
    }

    public record SystemHealthDto(
        String status,
        String databaseStatus,
        String executionEngineStatus,
        String javaVersion,
        String osName,
        long uptimeSeconds,
        long memoryUsedMb,
        long memoryTotalMb,
        long memoryMaxMb,
        int availableProcessors,
        long totalProblemsInCatalog,
        long totalTestCasesInDb,
        long totalPracticeSubmissions,
        long totalContestSubmissions,
        Instant checkedAt
    ) {}

    public record PowerCollegeDetailDto(
        UUID id,
        String collegeCode,
        String name,
        String officialEmail,
        UUID adminUserId,
        String adminName,
        String adminEmail,
        String department,
        String city,
        String state,
        String country,
        String address,
        String website,
        String phone,
        Integer expectedStudents,
        long registeredStudentsCount,
        long activeTenureStudentsCount,
        long expiredTenureStudentsCount,
        String planCode,
        String planName,
        int contestQuotaTotal,
        int contestsUsed,
        int contestsLeft,
        Instant planExpiresAt,
        long totalContestsCreated,
        long contestsHappenedCount,
        long activeContestsCount,
        long upcomingContestsCount,
        long totalStudentParticipations,
        Instant createdAt
    ) {}

    public record PowerStudentDetailDto(
        UUID userId,
        String name,
        String email,
        String role,
        UUID collegeId,
        String collegeName,
        String collegeCode,
        String rollNumber,
        Integer tenureStartYear,
        Integer tenureEndYear,
        boolean isTenureExpired,
        int contestsAttempted,
        long contestsSubmitted,
        int totalContestScore,
        long practiceSolvedCount,
        Instant joinedAt
    ) {}

    public record PowerUserDetailDto(
        UUID userId,
        String name,
        String email,
        String role,
        boolean isAlsoStudent,
        boolean isCollegeAdmin,
        boolean isPowerUser,
        UUID collegeId,
        String collegeName,
        String collegeCode,
        String rollNumber,
        Integer tenureStartYear,
        Integer tenureEndYear,
        boolean isTenureExpired,
        String ownedCollegeName,
        String ownedCollegeCode,
        long practiceSolvedCount,
        long practiceSubmissionsCount,
        int contestsAttempted,
        Instant joinedAt
    ) {}

    public record PowerContestDetailDto(
        UUID contestId,
        String title,
        String slug,
        UUID collegeId,
        String collegeName,
        String collegeCode,
        String status,
        Instant startTime,
        Instant endTime,
        int durationMinutes,
        int totalProblems,
        long totalParticipants,
        long submittedCount,
        Instant createdAt
    ) {}

    public record PowerAdminOverviewDto(
        SystemHealthDto systemHealth,
        long totalRegisteredColleges,
        long totalRegisteredStudents,
        long totalRegisteredUsers,
        long totalUsersWhoAreAlsoStudents,
        long totalContestsHappened,
        long totalContestsScheduled,
        long totalActiveContests,
        long totalUpcomingContests,
        long totalContestParticipations,
        long totalContestSubmissions,
        List<PowerCollegeDetailDto> colleges,
        List<PowerStudentDetailDto> students,
        List<PowerUserDetailDto> users,
        List<PowerContestDetailDto> contests
    ) {}

    @GetMapping("/overview")
    public ResponseEntity<ApiResponse<PowerAdminOverviewDto>> getPlatformOverview(HttpServletRequest request) {
        User current = currentUserResolver.resolveUser(request);
        if (!currentUserResolver.isPowerUser(current)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.error("Access restricted to Platform Power User."));
        }

        return ResponseEntity.ok(
            ApiResponse.ok("Power Admin platform overview retrieved", powerAdminService.buildPlatformOverview())
        );
    }
}
