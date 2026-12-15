package com.katasphere.execution.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;

public final class TraceDtos {

    private TraceDtos() {}

    public record TraceCodeRequest(
        @NotBlank(message = "Code is required")
        @Size(max = 32768, message = "Code exceeds maximum size of 32 KB")
        String code,

        @NotBlank(message = "Language is required")
        @Size(max = 32)
        String language,

        @Size(max = 4096, message = "Input exceeds maximum size of 4 KB")
        String input,

        @Size(max = 128)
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
