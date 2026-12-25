package com.katasphere.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.katasphere.auth.AuthDtos;
import com.katasphere.auth.RegisterRequest;
import com.katasphere.auth.TokenProvider;
import com.katasphere.contest.*;
import com.katasphere.execution.CodeExecutionTracer;
import com.katasphere.execution.CodeHarnessGenerator;
import com.katasphere.execution.LocalExecutionEngine;
import com.katasphere.execution.dto.ExecutionResultDto;
import com.katasphere.execution.dto.RunCodeRequest;
import com.katasphere.execution.dto.TraceDtos;
import com.katasphere.problem.Problem;
import com.katasphere.problem.ProblemRepository;
import com.katasphere.problem.TestCase;
import com.katasphere.problem.TestCaseRepository;
import com.katasphere.user.User;
import com.katasphere.user.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class SecurityHardeningRegressionTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private TokenProvider tokenProvider;

    @Autowired
    private CodeExecutionTracer codeExecutionTracer;

    @Autowired
    private CodeHarnessGenerator codeHarnessGenerator;

    @Autowired
    private LocalExecutionEngine localExecutionEngine;

    @Autowired
    private ContestExecutionService contestExecutionService;

    @Autowired
    private ContestService contestService;

    @Autowired
    private ContestRepository contestRepository;

    @Autowired
    private ContestProblemRepository contestProblemRepository;

    @Autowired
    private ContestParticipantRepository contestParticipantRepository;

    @Autowired
    private ProblemRepository problemRepository;

    @Autowired
    private TestCaseRepository testCaseRepository;

    @Autowired
    private UserRepository userRepository;

    @Test
    void unauthenticatedRequestsShouldBeBlockedOnProtectedEndpoints() throws Exception {
        // 1. Unauthenticated /submissions/trace must return 401
        mockMvc.perform(post("/api/v1/submissions/trace")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"def f(): return 1\",\"language\":\"PYTHON\",\"input\":\"\"}"))
            .andExpect(status().isUnauthorized());

        // 2. Unauthenticated /admin/contests must return 401
        mockMvc.perform(get("/api/v1/admin/contests"))
            .andExpect(status().isUnauthorized());

        // 3. Unauthenticated /power-admin/overview must return 401
        mockMvc.perform(get("/api/v1/power-admin/overview"))
            .andExpect(status().isUnauthorized());

        // 4. Legacy hardcoded X-Admin-Key must NEVER grant access to /admin/problems
        mockMvc.perform(post("/api/v1/admin/problems")
                .header("X-Admin-Key", "katasphere-admin-secret-2026")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Hack\",\"difficulty\":\"EASY\",\"description\":\"x\",\"constraintsText\":\"x\"}"))
            .andExpect(status().isForbidden());
    }

    @Test
    void normalUserCannotAccessPowerAdminAndTokenIsRevokedOnLogout() throws Exception {
        // Register normal user with valid OTP
        String email = "sec.regression@example.com";
        MvcResult otpRes = mockMvc.perform(post("/api/v1/auth/otp/send")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new AuthDtos.SendOtpRequest(email, "REGISTER"))))
            .andExpect(status().isOk())
            .andReturn();

        String otp = objectMapper.readTree(otpRes.getResponse().getContentAsString())
            .path("data").path("devOtp").asText();

        MvcResult regRes = mockMvc.perform(post("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new RegisterRequest("Normal User", email, "Password123", otp))))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.data.user.isPremium").value(false))
            .andReturn();

        JsonNode regJson = objectMapper.readTree(regRes.getResponse().getContentAsString());
        String token = regJson.path("data").path("token").asText();
        assertThat(token).isNotBlank();

        // Normal user must get 403 Forbidden on /power-admin/overview
        mockMvc.perform(get("/api/v1/power-admin/overview")
                .header("Authorization", "Bearer " + token))
            .andExpect(status().isForbidden());

        // Normal user can access /api/v1/users/me before logout
        mockMvc.perform(get("/api/v1/users/me")
                .header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.email").value(email));

        // Logout revokes the Bearer token immediately
        mockMvc.perform(post("/api/v1/auth/logout")
                .header("Authorization", "Bearer " + token))
            .andExpect(status().isOk());

        assertThat(tokenProvider.validateToken(token)).isNull();

        // Using revoked Bearer token must fail with 401
        mockMvc.perform(get("/api/v1/users/me")
                .header("Authorization", "Bearer " + token))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void outOfProcessJavaTracerExecutesSafelyAndReturnsTraceSteps() {
        String javaCode = """
            class Solution {
                public int[] twoSum(int[] nums, int target) {
                    for (int i = 0; i < nums.length; i++) {
                        for (int j = i + 1; j < nums.length; j++) {
                            if (nums[i] + nums[j] == target) {
                                return new int[]{i, j};
                            }
                        }
                    }
                    return new int[]{};
                }
            }
            """;

        TraceDtos.TraceCodeResponse response = codeExecutionTracer.trace(
            new TraceDtos.TraceCodeRequest(javaCode, "JAVA", "nums = [3, 2, 4], target = 6", "two-sum")
        );

        assertThat(response.tracedFromUserCode()).isTrue();
        assertThat(response.actualOutput()).isEqualTo("[1,2]");
        assertThat(response.steps()).isNotEmpty();
    }

    @Test
    void pythonAndJsHarnessesBlockCustomInputCodeInjection() {
        String pyInjection = "'''\nprint('PWNED_PY')\n'''\n__import__('os').system('echo PWNED_PY')";
        String pyCode = "class Solution:\n    def echo(self, x):\n        return str(x)\n";

        String pyHarness = codeHarnessGenerator.generateHarness("PYTHON", pyCode, pyInjection);
        assertThat(pyHarness).doesNotContain("PWNED_PY");
        assertThat(pyHarness).doesNotContain("exec(");
        assertThat(pyHarness).contains("ast.literal_eval");

        ExecutionResultDto pyResult = localExecutionEngine.execute(
            "PYTHON",
            pyCode,
            List.of(new TestCase(null, 1, pyInjection, "", false)),
            "test-slug"
        );
        String pyActual = pyResult.testCases().isEmpty() ? "" : String.valueOf(pyResult.testCases().get(0).actualOutput());
        assertThat(pyActual).doesNotContain("PWNED_PY");

        String jsInjection = "nums = [1,2]`, console.log('PWNED_JS'), `${process.exit(99)}`";
        String jsCode = "function echo(x) { return String(x); }";
        String jsHarness = codeHarnessGenerator.generateHarness("JAVASCRIPT", jsCode, jsInjection);
        assertThat(jsHarness).doesNotContain("PWNED_JS");
        assertThat(jsHarness).doesNotContain("process.exit(99)");

        ExecutionResultDto jsResult = localExecutionEngine.execute(
            "JAVASCRIPT",
            jsCode,
            List.of(new TestCase(null, 1, jsInjection, "", false)),
            "test-slug"
        );
        String jsActual = jsResult.testCases().isEmpty() ? "" : String.valueOf(jsResult.testCases().get(0).actualOutput());
        assertThat(jsActual).doesNotContain("PWNED_JS");
    }

    @Test
    void bearerAuthIsStatelessAndContestJoinIsRateLimited() throws Exception {
        // Unauthenticated /api/v1/contests must return 401
        mockMvc.perform(get("/api/v1/contests"))
            .andExpect(status().isUnauthorized());

        User user = userRepository.save(new User(
            "Stateless Tester",
            "stateless.tester@example.com",
            "hashed-pw"
        ));
        String token = tokenProvider.createToken(user.getId(), user.getEmail(), user.getRole());

        // Bearer-authenticated request must NOT allocate an HttpSession
        MvcResult meRes = mockMvc.perform(get("/api/v1/users/me")
                .header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andReturn();
        assertThat(meRes.getRequest().getSession(false)).isNull();

        // Brute-forcing contest accessCode must be rate-limited after 5 attempts/minute
        String payload = "{\"accessCode\":\"WRONG123\"}";
        for (int i = 0; i < 5; i++) {
            mockMvc.perform(post("/api/v1/contests/rate-limit-exam/join")
                    .header("Authorization", "Bearer " + token)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(payload))
                .andExpect(status().isBadRequest());
        }
        mockMvc.perform(post("/api/v1/contests/rate-limit-exam/join")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isTooManyRequests());
    }

    @Test
    void contestRunSampleCodeBlocksIdorAndNeverLeaksHiddenTestCases() {
        User admin = new User("Admin", "idor.admin@example.com", "pw");
        admin.setRole("COLLEGE_ADMIN");
        admin = userRepository.save(admin);

        User student = new User("Student", "idor.student@example.com", "pw");
        student.setRole("COLLEGE_STUDENT");
        student = userRepository.save(student);

        Problem inContest = new Problem();
        inContest.setSlug("idor-in-contest");
        inContest.setTitle("In Contest Problem");
        inContest.setDifficulty("EASY");
        inContest.setDescription("Desc");
        inContest.setConstraintsText("Constraints");
        inContest.setStarterCode("{}");
        inContest = problemRepository.save(inContest);

        Problem outsideContest = new Problem();
        outsideContest.setSlug("idor-outside-contest");
        outsideContest.setTitle("Outside Secret Problem");
        outsideContest.setDifficulty("HARD");
        outsideContest.setDescription("Secret");
        outsideContest.setConstraintsText("Constraints");
        outsideContest.setStarterCode("{}");
        outsideContest = problemRepository.save(outsideContest);

        // Only a HIDDEN test case exists on inContest
        testCaseRepository.save(new TestCase(inContest, 1, "SECRET_HIDDEN_INPUT", "SECRET_HIDDEN_OUTPUT", true));

        Contest contest = contestRepository.save(new Contest(
            "Test College",
            "IDOR Security Exam",
            "idor-security-exam",
            "Exam",
            "SECRET99",
            Instant.now().minusSeconds(60),
            Instant.now().plusSeconds(3600),
            60,
            "POINTS",
            true,
            3,
            true,
            admin
        ));
        contestProblemRepository.save(new ContestProblem(contest, inContest, 1, 100));
        contestParticipantRepository.save(new ContestParticipant(contest, student));

        final Problem finalOutside = outsideContest;
        final User finalStudent = student;
        RunCodeRequest req = new RunCodeRequest("idor-outside-contest", "PYTHON", "def f(x): return x", null);

        // 1. Attempting to run a problem NOT belonging to the contest must be rejected
        assertThatThrownBy(() ->
            contestExecutionService.runSampleCode(contest.getSlug(), finalOutside.getId(), req, finalStudent)
        )
            .isInstanceOf(IllegalArgumentException.class)
            .hasMessageContaining("not part of this examination");

        // 2. Running sample cases on a contest problem with only hidden cases must NEVER leak hidden cases
        ExecutionResultDto sampleResult = contestExecutionService.runSampleCode(
            contest.getSlug(),
            inContest.getId(),
            new RunCodeRequest("idor-in-contest", "PYTHON", "def f(x): return x", null),
            finalStudent
        );
        assertThat(sampleResult.testCases())
            .noneMatch(tc -> "SECRET_HIDDEN_INPUT".equals(tc.input()) || "SECRET_HIDDEN_OUTPUT".equals(tc.expectedOutput()));
    }

    @Test
    void hiddenTestCasesAndStdoutAreRedactedInExecutionResults() {
        TestCase hiddenCase = new TestCase(null, 1, "SECRET_HIDDEN_INPUT_99", "SECRET_HIDDEN_EXPECTED_99", true);
        String sneakyPy = "def solve(x):\n    print('LEAK:' + str(x))\n    return 'WRONG'\n";

        ExecutionResultDto result = localExecutionEngine.execute("PYTHON", sneakyPy, List.of(hiddenCase), "secret-prob");

        assertThat(result.verdict()).isEqualTo("WRONG_ANSWER");
        assertThat(result.testCases()).hasSize(1);
        var tcResult = result.testCases().get(0);
        assertThat(tcResult.input()).isEqualTo("[Hidden Test Case]");
        assertThat(tcResult.expectedOutput()).isEqualTo("[Hidden Test Case]");
        assertThat(tcResult.actualOutput()).isEqualTo("[Hidden Test Case]");
        assertThat(tcResult.stdout()).isNull();
    }

    @Test
    void javaHarnessUsesBase64ForFallbackInputAndFormatsDoubleArraysSafely() {
        String unicodeBreakout = "\\u0022; System.exit(99); //";
        String javaDoubleCode = """
            class Solution {
                public double[] getRates(int n) {
                    return new double[]{1.5, 2.5};
                }
            }
            """;

        String harness = codeHarnessGenerator.generateHarness("JAVA", javaDoubleCode, unicodeBreakout);
        assertThat(harness).contains("Base64.getDecoder().decode");
        assertThat(harness).doesNotContain("System.exit(99)");

        ExecutionResultDto result = localExecutionEngine.execute(
            "JAVA",
            javaDoubleCode,
            List.of(new TestCase(null, 1, "n = 2", "[1.5, 2.5]", false)),
            "rates-test"
        );
        assertThat(result.verdict()).isEqualTo("ACCEPTED");
    }

    @Test
    void unsupportedRuntimeReturnsExplicitErrorInsteadOfFakeAccepted() {
        // Previously simulateExecution returned "49" whenever sourceCode contained "return true"
        ExecutionResultDto result = localExecutionEngine.execute(
            "CPP",
            "// return true\nint main() { return 0; }",
            List.of(new TestCase(null, 1, "1", "49", false)),
            "cpp-fake-check"
        );
        assertThat(result.verdict()).isEqualTo("RUNTIME_ERROR");
        assertThat(result.passedTestCases()).isZero();
        assertThat(result.errorMessage()).contains("not installed");
    }

    @Test
    void normalUserIsBlockedFromAdminContestsAndUnconfiguredOAuthTokensAreRejected() throws Exception {
        User normalUser = userRepository.save(new User("Plain User", "plain.user@example.com", "pw"));
        String token = tokenProvider.createToken(normalUser.getId(), normalUser.getEmail(), normalUser.getRole());

        // Normal user (collegeId == null, role == USER) must get 403 Forbidden on /api/v1/admin/contests
        mockMvc.perform(get("/api/v1/admin/contests")
                .header("Authorization", "Bearer " + token))
            .andExpect(status().isForbidden());

        // Unconfigured direct Google ID/Access tokens must be rejected (no confused-deputy bypass)
        mockMvc.perform(post("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"idToken\":\"fake.id.token\"}"))
            .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"googleAccessToken\":\"fake.access.token\"}"))
            .andExpect(status().isBadRequest());
    }

    @Test
    void javaTracerBlocksUnicodeEscapeInjectionAndRunsSafely() {
        String javaCode = """
            class Solution {
                public String echo(String s) {
                    return s;
                }
            }
            """;

        TraceDtos.TraceCodeResponse response = codeExecutionTracer.trace(
            new TraceDtos.TraceCodeRequest(javaCode, "JAVA", "s = \"\\u0022; System.exit(99); //\"", "echo-test")
        );

        assertThat(response.tracedFromUserCode()).isTrue();
        assertThat(response.error()).isNull();
    }

    @Test
    void finishExamIsIdempotentAndPreventsPostSubmitTabSwitchMutations() {
        User admin = new User("Admin R4", "r4.admin@example.com", "pw");
        admin.setRole("COLLEGE_ADMIN");
        admin = userRepository.save(admin);

        User student = new User("Student R4", "r4.student@example.com", "pw");
        student.setRole("COLLEGE_STUDENT");
        student = userRepository.save(student);

        Contest contest = contestRepository.save(new Contest(
            "R4 College",
            "Idempotency Exam",
            "r4-idempotency-exam",
            "Desc",
            "PASS123",
            Instant.now().minusSeconds(60),
            Instant.now().plusSeconds(3600),
            60,
            "POINTS",
            true,
            3,
            true,
            admin
        ));
        contestParticipantRepository.save(new ContestParticipant(contest, student));

        var firstFinish = contestService.finishExam(contest.getSlug(), student);
        assertThat(firstFinish.status()).isEqualTo("SUBMITTED");
        assertThat(firstFinish.submittedAt()).isNotNull();

        // Calling finishExam again must preserve original submittedAt timestamp
        var secondFinish = contestService.finishExam(contest.getSlug(), student);
        assertThat(secondFinish.submittedAt()).isEqualTo(firstFinish.submittedAt());

        // Recording a tab switch after SUBMITTED must not mutate tabSwitchCount
        var afterTab = contestService.recordTabSwitch(contest.getSlug(), student);
        assertThat(afterTab.tabSwitchCount()).isEqualTo(firstFinish.tabSwitchCount());
        assertThat(afterTab.status()).isEqualTo("SUBMITTED");
    }

    @Test
    void globalExceptionHandlerAndBatchedCompaniesEndpointWorkCleanly() throws Exception {
        // Unsupported HTTP method must return structured 405 instead of 500
        mockMvc.perform(delete("/api/v1/health"))
            .andExpect(status().isMethodNotAllowed())
            .andExpect(jsonPath("$.type").value("METHOD_NOT_ALLOWED"));

        // Batched CompanyService single-query catalog endpoint returns all 8 companies cleanly
        mockMvc.perform(get("/api/v1/companies"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.length()").value(8));
    }
}
