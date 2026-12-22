package com.katasphere.user;

import com.katasphere.config.CacheConfig;
import com.katasphere.execution.dto.SubmissionDto;
import com.katasphere.problem.ProblemService;
import com.katasphere.submission.SubmissionRepository;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

@Service
public class UserDashboardService {

    private final SubmissionRepository submissionRepository;
    private final ProblemService problemService;

    public UserDashboardService(
        SubmissionRepository submissionRepository,
        ProblemService problemService
    ) {
        this.submissionRepository = submissionRepository;
        this.problemService = problemService;
    }

    /**
     * Optimized dashboard loader: uses cached problem difficulty counts + batched GROUP BY
     * submission aggregations (4 queries instead of 11 separate queries per page load).
     */
    @Cacheable(cacheNames = CacheConfig.USER_DASHBOARD, key = "#user.id", condition = "#user != null && #user.id != null")
    @Transactional(readOnly = true)
    public UserDashboardDto getUserDashboard(User user) {
        Map<String, Long> problemCounts = problemService.getDifficultyCounts();
        long totalProblems = problemCounts.getOrDefault("TOTAL", 0L);
        long totalEasy = problemCounts.getOrDefault("EASY", 0L);
        long totalMedium = problemCounts.getOrDefault("MEDIUM", 0L);
        long totalHard = problemCounts.getOrDefault("HARD", 0L);

        long easySolved = 0L;
        long mediumSolved = 0L;
        long hardSolved = 0L;
        for (Object[] row : submissionRepository.countDistinctSolvedByDifficultyForUser(user)) {
            String diff = row[0] != null ? row[0].toString().toUpperCase() : "";
            long cnt = ((Number) row[1]).longValue();
            switch (diff) {
                case "EASY" -> easySolved = cnt;
                case "MEDIUM" -> mediumSolved = cnt;
                case "HARD" -> hardSolved = cnt;
                default -> {}
            }
        }
        long totalSolved = easySolved + mediumSolved + hardSolved;

        long totalSubmissions = 0L;
        long acceptedSubmissions = 0L;
        for (Object[] row : submissionRepository.countByVerdictForUser(user)) {
            String verdict = row[0] != null ? row[0].toString().toUpperCase() : "";
            long cnt = ((Number) row[1]).longValue();
            totalSubmissions += cnt;
            if ("ACCEPTED".equals(verdict)) {
                acceptedSubmissions = cnt;
            }
        }

        double acceptanceRate = totalSubmissions > 0
            ? Math.round(((double) acceptedSubmissions / totalSubmissions * 100.0) * 10.0) / 10.0
            : 0.0;

        Pageable recentLimit = PageRequest.of(0, 20);
        List<SubmissionDto> recentSubmissions = submissionRepository
            .findByUserWithProblemOrderByCreatedAtDesc(user, recentLimit)
            .stream()
            .map(SubmissionDto::fromEntity)
            .toList();

        List<String> solvedProblemSlugs = submissionRepository.findDistinctSolvedProblemSlugsByUser(user);

        return new UserDashboardDto(
            totalSolved,
            totalProblems,
            easySolved,
            totalEasy,
            mediumSolved,
            totalMedium,
            hardSolved,
            totalHard,
            totalSubmissions,
            acceptedSubmissions,
            acceptanceRate,
            recentSubmissions,
            solvedProblemSlugs
        );
    }
}
