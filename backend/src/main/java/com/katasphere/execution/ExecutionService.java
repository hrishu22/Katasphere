package com.katasphere.execution;

import com.katasphere.config.CacheConfig;
import com.katasphere.execution.dto.ExecutionResultDto;
import com.katasphere.execution.dto.RunCodeRequest;
import com.katasphere.execution.dto.SubmissionDto;
import com.katasphere.execution.dto.SubmitCodeRequest;
import com.katasphere.execution.dto.TestCaseResultDto;
import com.katasphere.problem.*;
import com.katasphere.submission.Submission;
import com.katasphere.submission.SubmissionRepository;
import com.katasphere.user.User;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
public class ExecutionService {

    private final ProblemRepository problemRepository;
    private final TestCaseRepository testCaseRepository;
    private final SubmissionRepository submissionRepository;
    private final CodeExecutionProvider executionProvider;
    private final TransactionTemplate readTx;
    private final TransactionTemplate writeTx;
    private final CacheManager cacheManager;

    public ExecutionService(
        ProblemRepository problemRepository,
        TestCaseRepository testCaseRepository,
        SubmissionRepository submissionRepository,
        CodeExecutionProvider executionProvider,
        PlatformTransactionManager transactionManager,
        CacheManager cacheManager
    ) {
        this.problemRepository = problemRepository;
        this.testCaseRepository = testCaseRepository;
        this.submissionRepository = submissionRepository;
        this.executionProvider = executionProvider;
        this.readTx = new TransactionTemplate(transactionManager);
        this.readTx.setReadOnly(true);
        this.writeTx = new TransactionTemplate(transactionManager);
        this.cacheManager = cacheManager;
    }

    private record PreparedExecution(UUID problemId, String problemSlug, List<TestCase> testCases) {}

    /**
     * Runs code against sample test cases (or custom input) without persisting as an official submission.
     * Subprocess execution intentionally runs OUTSIDE any DB transaction so HikariCP connections are never held.
     */
    public ExecutionResultDto runCode(RunCodeRequest request) {
        PreparedExecution prepared = readTx.execute(status -> {
            Problem problem = problemRepository.findBySlug(request.problemSlug())
                .orElseThrow(() -> new IllegalArgumentException("Problem not found: " + request.problemSlug()));

            List<TestCase> testCasesToRun;
            if (request.customInput() != null && !request.customInput().isBlank()) {
                TestCase customCase = new TestCase(problem, 1, request.customInput(), "", false);
                testCasesToRun = List.of(customCase);
            } else {
                testCasesToRun = testCaseRepository.findByProblemAndIsHiddenFalseOrderByPositionAsc(problem);
                if (testCasesToRun.isEmpty()) {
                    // Fallback to sample public examples (materialized inside read transaction)
                    testCasesToRun = new ArrayList<>();
                    for (ProblemExample ex : problem.getExamples()) {
                        testCasesToRun.add(new TestCase(problem, ex.getPosition(), ex.getInput(), ex.getExpectedOutput(), false));
                    }
                }
            }
            return new PreparedExecution(problem.getId(), problem.getSlug(), List.copyOf(testCasesToRun));
        });

        return executionProvider.execute(
            request.language(),
            request.sourceCode(),
            prepared.testCases(),
            prepared.problemSlug()
        );
    }

    /**
     * Evaluates code against full test suites and saves submission record.
     * DB connection is acquired briefly for pre-read and post-write, never during subprocess execution.
     */
    public SubmissionDto submitCode(SubmitCodeRequest request, User user) {
        PreparedExecution prepared = readTx.execute(status -> {
            Problem problem = problemRepository.findBySlug(request.problemSlug())
                .orElseThrow(() -> new IllegalArgumentException("Problem not found: " + request.problemSlug()));

            List<TestCase> allTestCases = testCaseRepository.findByProblemOrderByPositionAsc(problem);
            if (allTestCases.isEmpty()) {
                allTestCases = new ArrayList<>();
                for (ProblemExample ex : problem.getExamples()) {
                    allTestCases.add(new TestCase(problem, ex.getPosition(), ex.getInput(), ex.getExpectedOutput(), false));
                }
            }
            return new PreparedExecution(problem.getId(), problem.getSlug(), List.copyOf(allTestCases));
        });

        ExecutionResultDto execResult = executionProvider.execute(
            request.language(),
            request.sourceCode(),
            prepared.testCases(),
            prepared.problemSlug()
        );

        TestCaseResultDto failedCase = null;
        if (!"ACCEPTED".equals(execResult.verdict())) {
            failedCase = execResult.testCases().stream()
                .filter(tc -> !tc.passed())
                .findFirst()
                .orElse(null);
        }
        final TestCaseResultDto finalFailedCase = failedCase;

        SubmissionDto saved = writeTx.execute(status -> {
            Problem problem = problemRepository.findById(prepared.problemId())
                .orElseThrow(() -> new IllegalArgumentException("Problem not found: " + prepared.problemSlug()));

            Submission submission = new Submission(
                user,
                problem,
                request.language(),
                request.sourceCode(),
                execResult.verdict(),
                execResult.passedTestCases(),
                execResult.totalTestCases(),
                execResult.runtimeMs(),
                execResult.memoryKb(),
                execResult.errorMessage()
            );

            submission = submissionRepository.save(submission);
            return SubmissionDto.fromEntity(submission, finalFailedCase);
        });

        if (user != null && user.getId() != null) {
            Cache dashCache = cacheManager.getCache(CacheConfig.USER_DASHBOARD);
            if (dashCache != null) {
                dashCache.evict(user.getId());
            }
        }
        return saved;
    }

    @Transactional(readOnly = true)
    public List<SubmissionDto> getProblemSubmissions(User user, String problemSlug) {
        if (user == null) return List.of();
        Problem problem = problemRepository.findBySlug(problemSlug).orElse(null);
        if (problem == null) return List.of();

        return submissionRepository.findByUserAndProblemOrderByCreatedAtDesc(user, problem)
            .stream()
            .map(SubmissionDto::fromEntity)
            .toList();
    }
}
