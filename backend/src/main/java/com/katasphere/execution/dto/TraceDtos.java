package com.katasphere.execution.dto;

import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.Map;

public final class TraceDtos {

    private TraceDtos() {}

    public record TraceCodeRequest(
        @NotBlank(message = "Code is required")
        String code,

        @NotBlank(message = "Language is required")
        String language,

        String input,

        String problemSlug
    ) {}

    public record TraceStepDto(
        int stepIndex,
        int lineNumber,
        String codeLine,
        String event,
        String description,
        Map<String, Object> variables,
        List<String> changedVariables,
        Object returnValue,
        String stdout
    ) {}

    public record TraceCodeResponse(
        boolean tracedFromUserCode,
        String executionMode,
        String language,
        List<String> codeLines,
        String actualOutput,
        String userStdout,
        long runtimeMs,
        String error,
        List<TraceStepDto> steps
    ) {}
}
