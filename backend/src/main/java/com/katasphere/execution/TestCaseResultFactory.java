package com.katasphere.execution;

import com.katasphere.execution.dto.TestCaseResultDto;
import com.katasphere.problem.TestCase;

/**
 * Shared factory for constructing {@link TestCaseResultDto} instances across all execution providers.
 * Enforces consistent redaction of hidden test case inputs, expected outputs, actual outputs,
 * and debug stdout so secret evaluation cases cannot be extracted via submission responses.
 */
final class TestCaseResultFactory {

    static final String HIDDEN_PLACEHOLDER = "[Hidden Test Case]";

    private TestCaseResultFactory() {}

    static TestCaseResultDto create(
        TestCase tc,
        int caseNumber,
        boolean passed,
        String actualOutput,
        String errorMessage,
        Long runtimeMs,
        Long memoryKb,
        String status,
        String userStdout
    ) {
        boolean hidden = tc != null && tc.isHidden();
        String safeInput = hidden ? HIDDEN_PLACEHOLDER : (tc != null ? tc.getInput() : "");
        String safeExpected = hidden ? HIDDEN_PLACEHOLDER : (tc != null ? tc.getExpectedOutput() : "");
        String safeActual = hidden ? (passed ? "Passed" : HIDDEN_PLACEHOLDER) : actualOutput;
        // Redact debug stdout on hidden test cases so solutions cannot exfiltrate secret inputs via print()
        String safeStdout = hidden ? null : userStdout;

        return new TestCaseResultDto(
            caseNumber,
            passed,
            safeInput,
            safeExpected,
            safeActual,
            errorMessage,
            runtimeMs,
            memoryKb,
            status,
            safeStdout
        );
    }
}
