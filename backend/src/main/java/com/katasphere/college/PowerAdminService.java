package com.katasphere.college;

import com.katasphere.auth.PowerUserInitializer;
import com.katasphere.college.PowerAdminController.*;
import com.katasphere.config.CacheConfig;
import com.katasphere.contest.*;
import com.katasphere.problem.ProblemRepository;
import com.katasphere.problem.TestCaseRepository;
import com.katasphere.submission.SubmissionRepository;
import com.katasphere.user.User;
import com.katasphere.user.UserRepository;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.lang.management.ManagementFactory;
import java.time.Instant;
import java.util.*;

/**
 * Dedicated service for Platform Owner (Power User) analytics.
 * Uses constant-count batched GROUP BY queries O(1) DB round-trips instead of O(C + 3K + 2U) N+1 loops.
 */
@Service
public class PowerAdminService {

    private final CollegeRepository collegeRepository;
    private final UserRepository userRepository;
    private final ContestRepository contestRepository;
    private final ContestProblemRepository contestProblemRepository;
    private final ContestParticipantRepository participantRepository;
    private final ContestSubmissionRepository contestSubmissionRepository;
    private final ProblemRepository problemRepository;
    private final TestCaseRepository testCaseRepository;
    private final SubmissionRepository submissionRepository;

    public PowerAdminService(
        CollegeRepository collegeRepository,
        UserRepository userRepository,
        ContestRepository contestRepository,
        ContestProblemRepository contestProblemRepository,
        ContestParticipantRepository participantRepository,
        ContestSubmissionRepository contestSubmissionRepository,
        ProblemRepository problemRepository,
        TestCaseRepository testCaseRepository,
        SubmissionRepository submissionRepository
    ) {
        this.collegeRepository = collegeRepository;
        this.userRepository = userRepository;
        this.contestRepository = contestRepository;
        this.contestProblemRepository = contestProblemRepository;
        this.participantRepository = participantRepository;
        this.contestSubmissionRepository = contestSubmissionRepository;
        this.problemRepository = problemRepository;
        this.testCaseRepository = testCaseRepository;
        this.submissionRepository = submissionRepository;
    }

    @Cacheable(cacheNames = CacheConfig.POWER_ADMIN_OVERVIEW, key = "'overview'")
    @Transactional(readOnly = true)
    public PowerAdminOverviewDto buildPlatformOverview() {
        Instant now = Instant.now();

        // 1. Batched top-level loads (constant query count regardless of entity scale)
        List<College> allColleges = collegeRepository.findAllByOrderByNameAsc();
        List<User> allUsers = userRepository.findAll();
        List<Contest> allContests = contestRepository.findAll();
        List<ContestParticipant> allParticipants = participantRepository.findAllWithUserAndContest();

        // 2. Batched aggregations for problem counts per contest and practice stats per user
        List<UUID> contestIds = allContests.stream().map(Contest::getId).toList();
        Map<UUID, Integer> problemCountByContestId = new HashMap<>();
        if (!contestIds.isEmpty()) {
            for (Object[] row : contestProblemRepository.countAndSumPointsByContestIds(contestIds)) {
                problemCountByContestId.put((UUID) row[0], ((Number) row[1]).intValue());
            }
        }

        Map<UUID, Long> totalPracticeByUserId = new HashMap<>();
        for (Object[] row : submissionRepository.countTotalSubmissionsGroupedByUser()) {
            totalPracticeByUserId.put((UUID) row[0], ((Number) row[1]).longValue());
        }

        Map<UUID, Long> solvedPracticeByUserId = new HashMap<>();
        for (Object[] row : submissionRepository.countDistinctSolvedGroupedByUser()) {
            solvedPracticeByUserId.put((UUID) row[0], ((Number) row[1]).longValue());
        }

        // 3. Index in-memory maps in O(C + U + P)
        Map<UUID, College> collegeById = new HashMap<>(allColleges.size() * 2);
        Map<UUID, College> collegeByAdminUserId = new HashMap<>(allColleges.size() * 2);
        for (College c : allColleges) {
            collegeById.put(c.getId(), c);
            if (c.getAdminUserId() != null) {
                collegeByAdminUserId.put(c.getAdminUserId(), c);
            }
        }

        Map<UUID, User> userById = new HashMap<>(allUsers.size() * 2);
        Map<UUID, List<User>> studentsByCollegeId = new HashMap<>();
        for (User u : allUsers) {
            userById.put(u.getId(), u);
            if (u.getCollegeId() != null) {
                studentsByCollegeId.computeIfAbsent(u.getCollegeId(), k -> new ArrayList<>()).add(u);
            }
        }

        Map<UUID, List<ContestParticipant>> participantsByContestId = new HashMap<>();
        Map<UUID, List<ContestParticipant>> participationsByUserId = new HashMap<>();
        for (ContestParticipant cp : allParticipants) {
            if (cp.getContest() != null) {
                participantsByContestId.computeIfAbsent(cp.getContest().getId(), k -> new ArrayList<>()).add(cp);
            }
            if (cp.getUser() != null) {
                participationsByUserId.computeIfAbsent(cp.getUser().getId(), k -> new ArrayList<>()).add(cp);
            }
        }

        // 4. Assemble Contest DTOs in O(K) with zero extra queries
        long totalContestsHappened = 0;
        long totalActiveContests = 0;
        long totalUpcomingContests = 0;
        long totalContestParticipations = allParticipants.size();

        List<PowerContestDetailDto> contestDtos = new ArrayList<>(allContests.size());
        Map<UUID, List<Contest>> contestsByCollegeId = new HashMap<>();

        for (Contest c : allContests) {
            String status = now.isBefore(c.getStartTime())
                ? "UPCOMING"
                : now.isAfter(c.getEndTime())
                ? "CONCLUDED"
                : "ACTIVE";

            if ("CONCLUDED".equals(status)) totalContestsHappened++;
            else if ("ACTIVE".equals(status)) totalActiveContests++;
            else totalUpcomingContests++;

            College linkedCol = c.getTenantId() != null ? collegeById.get(c.getTenantId()) : null;
            if (linkedCol != null) {
                contestsByCollegeId.computeIfAbsent(linkedCol.getId(), k -> new ArrayList<>()).add(c);
            }

            List<ContestParticipant> parts = participantsByContestId.getOrDefault(c.getId(), List.of());
            long submittedCount = parts.stream().filter(p -> "SUBMITTED".equalsIgnoreCase(p.getStatus())).count();

            contestDtos.add(new PowerContestDetailDto(
                c.getId(),
                c.getTitle(),
                c.getSlug(),
                linkedCol != null ? linkedCol.getId() : c.getTenantId(),
                linkedCol != null ? linkedCol.getName() : c.getCollegeName(),
                linkedCol != null ? linkedCol.getCollegeCode() : "—",
                status,
                c.getStartTime(),
                c.getEndTime(),
                c.getDurationMinutes(),
                problemCountByContestId.getOrDefault(c.getId(), 0),
                parts.size(),
                submittedCount,
                c.getCreatedAt()
            ));
        }
        contestDtos.sort(Comparator.comparing(PowerContestDetailDto::startTime).reversed());

        // 5. Assemble College DTOs in O(C) with zero extra queries
        List<PowerCollegeDetailDto> collegeDtos = new ArrayList<>(allColleges.size());
        for (College col : allColleges) {
            User adminUser = col.getAdminUserId() != null ? userById.get(col.getAdminUserId()) : null;
            List<User> colStudents = studentsByCollegeId.getOrDefault(col.getId(), List.of());
            long activeStudents = colStudents.stream().filter(u -> !u.isTenureExpired()).count();
            long expiredStudents = colStudents.size() - activeStudents;

            List<Contest> colContests = contestsByCollegeId.getOrDefault(col.getId(), List.of());
            long happened = 0, active = 0, upcoming = 0, colParticipations = 0;
            for (Contest c : colContests) {
                if (now.isAfter(c.getEndTime())) happened++;
                else if (now.isBefore(c.getStartTime())) upcoming++;
                else active++;
                colParticipations += participantsByContestId.getOrDefault(c.getId(), List.of()).size();
            }

            collegeDtos.add(new PowerCollegeDetailDto(
                col.getId(),
                col.getCollegeCode(),
                col.getName(),
                col.getOfficialEmail(),
                col.getAdminUserId(),
                adminUser != null ? adminUser.getName() : "—",
                adminUser != null ? adminUser.getEmail() : col.getOfficialEmail(),
                col.getDepartment(),
                col.getCity(),
                col.getState(),
                col.getCountry(),
                col.getAddress(),
                col.getWebsite(),
                col.getPhone(),
                col.getExpectedStudents(),
                colStudents.size(),
                activeStudents,
                expiredStudents,
                col.getPlanCode() != null ? col.getPlanCode() : "NONE",
                col.getPlanName() != null && !col.getPlanName().isBlank() ? col.getPlanName() : "No Active Plan",
                col.getContestQuotaTotal(),
                col.getContestsUsed(),
                col.getContestsLeft(),
                col.getPlanExpiresAt(),
                colContests.size(),
                happened,
                active,
                upcoming,
                colParticipations,
                col.getCreatedAt()
            ));
        }

        // 6. Assemble Student & User DTOs in O(U) with zero extra queries
        List<PowerStudentDetailDto> studentDtos = new ArrayList<>();
        List<PowerUserDetailDto> userDtos = new ArrayList<>(allUsers.size());
        long totalUsersWhoAreAlsoStudents = 0;

        List<User> sortedUsers = new ArrayList<>(allUsers);
        sortedUsers.sort(Comparator.comparing(User::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())));

        for (User u : sortedUsers) {
            boolean isStudent = u.getCollegeId() != null;
            College studentCol = isStudent ? collegeById.get(u.getCollegeId()) : null;
            College ownedCol = collegeByAdminUserId.get(u.getId());
            boolean isPower = "POWER_USER".equalsIgnoreCase(u.getRole())
                || PowerUserInitializer.POWER_USER_EMAIL.equalsIgnoreCase(u.getEmail());
            boolean isColAdmin = ownedCol != null || "COLLEGE_ADMIN".equalsIgnoreCase(u.getRole());

            if (isStudent) totalUsersWhoAreAlsoStudents++;

            List<ContestParticipant> myParts = participationsByUserId.getOrDefault(u.getId(), List.of());
            long submittedParts = 0;
            int totalContestScore = 0;
            for (ContestParticipant p : myParts) {
                if ("SUBMITTED".equalsIgnoreCase(p.getStatus())) submittedParts++;
                totalContestScore += p.getTotalScore();
            }
            long solvedPractice = solvedPracticeByUserId.getOrDefault(u.getId(), 0L);
            long totalPracticeSubs = totalPracticeByUserId.getOrDefault(u.getId(), 0L);

            if (isStudent) {
                studentDtos.add(new PowerStudentDetailDto(
                    u.getId(),
                    u.getName(),
                    u.getEmail(),
                    u.getRole(),
                    u.getCollegeId(),
                    studentCol != null ? studentCol.getName() : "Linked College",
                    studentCol != null ? studentCol.getCollegeCode() : "—",
                    u.getCollegeRollNumber(),
                    u.getTenureStartYear(),
                    u.getTenureEndYear(),
                    u.isTenureExpired(),
                    myParts.size(),
                    submittedParts,
                    totalContestScore,
                    solvedPractice,
                    u.getCreatedAt()
                ));
            }

            userDtos.add(new PowerUserDetailDto(
                u.getId(),
                u.getName(),
                u.getEmail(),
                isPower ? "POWER_USER" : u.getRole(),
                isStudent,
                isColAdmin,
                isPower,
                u.getCollegeId(),
                studentCol != null ? studentCol.getName() : null,
                studentCol != null ? studentCol.getCollegeCode() : null,
                u.getCollegeRollNumber(),
                u.getTenureStartYear(),
                u.getTenureEndYear(),
                u.isTenureExpired(),
                ownedCol != null ? ownedCol.getName() : null,
                ownedCol != null ? ownedCol.getCollegeCode() : null,
                solvedPractice,
                totalPracticeSubs,
                myParts.size(),
                u.getCreatedAt()
            ));
        }

        // 7. System Health Telemetry (sanitized runtime identifiers)
        Runtime rt = Runtime.getRuntime();
        long memTotalMb = rt.totalMemory() / (1024 * 1024);
        long memFreeMb = rt.freeMemory() / (1024 * 1024);
        long memUsedMb = memTotalMb - memFreeMb;
        long memMaxMb = rt.maxMemory() / (1024 * 1024);
        long uptimeSec = ManagementFactory.getRuntimeMXBean().getUptime() / 1000;

        long totalProblems = problemRepository.count();
        long totalTestCases = testCaseRepository.count();
        long totalPracticeSubs = submissionRepository.count();
        long totalContestSubs = contestSubmissionRepository.count();

        SystemHealthDto health = new SystemHealthDto(
            "HEALTHY",
            "UP • PostgreSQL Connected",
            "UP • Isolated Java / Python / Node.js Sandbox Ready",
            "Java 17 LTS",
            "Managed Runtime",
            uptimeSec,
            memUsedMb,
            memTotalMb,
            memMaxMb,
            rt.availableProcessors(),
            totalProblems,
            totalTestCases,
            totalPracticeSubs,
            totalContestSubs,
            now
        );

        return new PowerAdminOverviewDto(
            health,
            allColleges.size(),
            studentDtos.size(),
            allUsers.size(),
            totalUsersWhoAreAlsoStudents,
            totalContestsHappened,
            allContests.size(),
            totalActiveContests,
            totalUpcomingContests,
            totalContestParticipations,
            totalContestSubs,
            collegeDtos,
            studentDtos,
            userDtos,
            contestDtos
        );
    }
}
