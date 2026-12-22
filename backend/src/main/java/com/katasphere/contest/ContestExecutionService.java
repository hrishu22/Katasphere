package com.katasphere.contest;

import com.katasphere.config.CacheConfig;
import com.katasphere.contest.dto.ContestSubmissionDto;
import com.katasphere.contest.dto.ContestSubmitCodeRequest;
import com.katasphere.execution.CodeExecutionProvider;
import com.katasphere.execution.dto.ExecutionResultDto;
import com.katasphere.execution.dto.RunCodeRequest;
import com.katasphere.problem.Problem;
import com.katasphere.problem.ProblemRepository;
import com.katasphere.problem.TestCase;
import com.katasphere.problem.TestCaseRepository;
import com.katasphere.user.User;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class ContestExecutionService {

    private final ContestRepository contestRepository;
    private final ContestProblemRepository contestProblemRepository;
    private final ContestParticipantRepository contestParticipantRepository;
    private final ContestSubmissionRepository contestSubmissionRepository;
    private final ProblemRepository problemRepository;
    private final TestCaseRepository testCaseRepository;
    private final CodeExecutionProvider executionProvider;
    private final TransactionTemplate writeTx;
    private final CacheManager cacheManager;

    public ContestExecutionService(
        ContestRepository contestRepository,
        ContestProblemRepository contestProblemRepository,
        ContestParticipantRepository contestParticipantRepository,
        ContestSubmissionRepository contestSubmissionRepository,
        ProblemRepository problemRepository,
        TestCaseRepository testCaseRepository,
        CodeExecutionProvider executionProvider,
        PlatformTransactionManager transactionManager,
        CacheManager cacheManager
    ) {
        this.contestRepository = contestRepository;
        this.contestProblemRepository = contestProblemRepository;
        this.contestParticipantRepository = contestParticipantRepository;
        this.contestSubmissionRepository = contestSubmissionRepository;
        this.problemRepository = problemRepository;
        this.testCaseRepository = testCaseRepository;
        this.executionProvider = executionProvider;
        this.writeTx = new TransactionTemplate(transactionManager);
        this.cacheManager = cacheManager;
    }

    private record PreparedContestExecution(
        UUID contestId,
        UUID participantId,
        UUID problemId,
        String problemSlug,
        int points,
        List<TestCase> testCases,
        String expiredMessage
    ) {}

    /**
     * Runs candidate code against PUBLIC sample cases only, verifying the problem belongs to this contest.
     * Subprocess execution runs OUTSIDE any DB transaction so HikariCP connections are never held.
     */
    public ExecutionResultDto runSampleCode(String slug, UUID problemId, RunCodeRequest request, User student) {
        PreparedContestExecution prepared = writeTx.execute(status -> {
            Contest contest = contestRepository.findBySlug(slug)
                .orElseThrow(() -> new IllegalArgumentException("Contest not found"));

            ContestParticipant participant = contestParticipantRepository
                .findByContestAndUser(contest, student)
                .orElseThrow(() -> new IllegalStateException("Student has not joined this contest"));

            String expiredMsg = checkTimeWindowAndAutoSubmitIfExpired(contest, participant);
            if (expiredMsg != null) {
                return new PreparedContestExecution(contest.getId(), participant.getId(), null, null, 0, List.of(), expiredMsg);
            }

            Problem problem = problemRepository.findById(problemId)
                .orElseThrow(() -> new IllegalArgumentException("Problem not found in contest"));

            // Authorization / IDOR check: verify problem actually belongs to this contest
            ContestProblem cp = contestProblemRepository.findByContestAndProblem(contest, problem)
                .orElseThrow(() -> new IllegalArgumentException("Problem is not part of this examination"));

            // Never fall back to hidden test cases — use only public test cases or public examples
            List<TestCase> sampleCases = testCaseRepository.findByProblemAndIsHiddenFalseOrderByPositionAsc(problem);
            if (sampleCases.isEmpty() && problem.getExamples() != null && !problem.getExamples().isEmpty()) {
                sampleCases = problem.getExamples().stream()
                    .map(ex -> new TestCase(problem, ex.getPosition(), ex.getInput(), ex.getExpectedOutput(), false))
                    .toList();
            }

            return new PreparedContestExecution(
                contest.getId(),
                participant.getId(),
                problem.getId(),
                problem.getSlug(),
                cp.getPoints(),
                List.copyOf(sampleCases),
                null
            );
        });

        if (prepared.expiredMessage() != null) {
            throw new IllegalStateException(prepared.expiredMessage());
        }

        return executionProvider.execute(
            request.language().toUpperCase(),
            request.sourceCode(),
            prepared.testCases(),
            prepared.problemSlug()
        );
    }

    /**
     * Evaluates official contest submission outside any DB transaction, then acquires a pessimistic row lock
     * on the ContestParticipant inside a brief write transaction so concurrent accepted submissions
     * can never double-award points.
     */
    public ContestSubmissionDto submitCode(String slug, ContestSubmitCodeRequest request, User student) {
        PreparedContestExecution prepared = writeTx.execute(status -> {
            Contest contest = contestRepository.findBySlug(slug)
                .orElseThrow(() -> new IllegalArgumentException("Contest not found"));

            ContestParticipant participant = contestParticipantRepository
                .findByContestAndUser(contest, student)
                .orElseThrow(() -> new IllegalStateException("Student has not joined this contest"));

            String expiredMsg = checkTimeWindowAndAutoSubmitIfExpired(contest, participant);
            if (expiredMsg != null) {
                return new PreparedContestExecution(contest.getId(), participant.getId(), null, null, 0, List.of(), expiredMsg);
            }

            Problem problem = problemRepository.findById(request.problemId())
                .orElseThrow(() -> new IllegalArgumentException("Problem not found in contest"));

            ContestProblem cp = contestProblemRepository
                .findByContestAndProblem(contest, problem)
                .orElseThrow(() -> new IllegalArgumentException("Problem is not part of this examination"));

            // Load all test cases (public + hidden)
            List<TestCase> allCases = testCaseRepository.findByProblemOrderByPositionAsc(problem);
            if (allCases.isEmpty() && problem.getExamples() != null && !problem.getExamples().isEmpty()) {
                allCases = problem.getExamples().stream()
                    .map(ex -> new TestCase(problem, ex.getPosition(), ex.getInput(), ex.getExpectedOutput(), false))
                    .toList();
            }

            return new PreparedContestExecution(
                contest.getId(),
                participant.getId(),
                problem.getId(),
                problem.getSlug(),
                cp.getPoints(),
                List.copyOf(allCases),
                null
            );
        });

        if (prepared.expiredMessage() != null) {
            throw new IllegalStateException(prepared.expiredMessage());
        }

        // Execute code strictly outside any DB transaction
        ExecutionResultDto execResult = executionProvider.execute(
            request.language().toUpperCase(),
            request.sourceCode(),
            prepared.testCases(),
            prepared.problemSlug()
        );

        boolean isAccepted = "ACCEPTED".equalsIgnoreCase(execResult.verdict());

        ContestSubmissionDto savedDto = writeTx.execute(status -> {
            Contest contest = contestRepository.findById(prepared.contestId())
                .orElseThrow(() -> new IllegalArgumentException("Contest not found"));

            // Pessimistic row lock serializes concurrent submissions from the same participant
            ContestParticipant lockedParticipant = contestParticipantRepository
                .findByIdForUpdate(prepared.participantId())
                .orElseThrow(() -> new IllegalStateException("Student has not joined this contest"));

            Problem problem = problemRepository.findById(prepared.problemId())
                .orElseThrow(() -> new IllegalArgumentException("Problem not found in contest"));

            int pointsAwarded = 0;
            if (isAccepted) {
                boolean alreadySolved = contestSubmissionRepository
                    .findFirstByParticipantAndProblemAndVerdict(lockedParticipant, problem, "ACCEPTED")
                    .isPresent();

                if (!alreadySolved) {
                    pointsAwarded = prepared.points();
                    lockedParticipant.setTotalScore(lockedParticipant.getTotalScore() + pointsAwarded);

                    long elapsedSeconds = Math.max(0L, Duration.between(lockedParticipant.getStartedAt(), Instant.now()).getSeconds());
                    lockedParticipant.setPenaltySeconds((int) (lockedParticipant.getPenaltySeconds() + elapsedSeconds));
                    lockedParticipant.setUpdatedAt(Instant.now());
                    contestParticipantRepository.save(lockedParticipant);
                }
            }

            ContestSubmission submission = new ContestSubmission(
                contest,
                lockedParticipant,
                problem,
                request.language().toUpperCase(),
                request.sourceCode(),
                execResult.verdict(),
                execResult.passedTestCases(),
                execResult.totalTestCases(),
                pointsAwarded,
                execResult.runtimeMs(),
                execResult.memoryKb(),
                execResult.compileOutput() != null ? execResult.compileOutput() : execResult.errorMessage()
            );

            submission = contestSubmissionRepository.save(submission);
            return ContestSubmissionDto.fromEntity(submission);
        });

        // Evict cached contest leaderboard immediately when points are awarded
        if (savedDto != null && savedDto.pointsAwarded() > 0) {
            Cache leaderboardCache = cacheManager.getCache(CacheConfig.CONTEST_LEADERBOARD);
            if (leaderboardCache != null) {
                leaderboardCache.evict(slug);
            }
        }

        return savedDto;
    }

    /**
     * Validates that the exam is open and the candidate has remaining time.
     * If individual duration has expired, persists SUBMITTED status (allowing caller's tx to commit)
     * and returns the error message to throw after commit.
     */
    private String checkTimeWindowAndAutoSubmitIfExpired(Contest contest, ContestParticipant participant) {
        Instant now = Instant.now();

        if (now.isBefore(contest.getStartTime())) {
            throw new IllegalStateException("This examination has not started yet. Please wait for the scheduled start time.");
        }

        if ("SUBMITTED".equalsIgnoreCase(participant.getStatus())) {
            throw new IllegalStateException("Your examination has already been completed and submitted.");
        }

        Instant durationExpiry = participant.getStartedAt().plus(Duration.ofMinutes(contest.getDurationMinutes()));
        if (now.isAfter(durationExpiry)) {
            participant.setStatus("SUBMITTED");
            participant.setSubmittedAt(durationExpiry);
            participant.setUpdatedAt(now);
            contestParticipantRepository.save(participant);
            return "Your individual examination duration has expired. Examination submitted.";
        }

        return null;
    }
}
