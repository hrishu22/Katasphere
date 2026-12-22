package com.katasphere.contest.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record CreateContestRequest(
    @Size(max = 255)
    String collegeName,

    @NotBlank(message = "Title is required")
    @Size(max = 255)
    String title,

    @Size(max = 255)
    String slug,

    @Size(max = 10000, message = "Description cannot exceed 10,000 characters")
    String description,

    @NotBlank(message = "Access code is required")
    @Size(min = 3, max = 50)
    String accessCode,

    @NotNull(message = "Start time is required")
    Instant startTime,

    @NotNull(message = "End time is required")
    Instant endTime,

    @Min(value = 0, message = "Duration cannot be negative")
    @Max(value = 600, message = "Duration cannot exceed 600 minutes")
    int durationMinutes,

    @Size(max = 32)
    String scoringSystem,

    Boolean allowTabSwitch,

    @Min(0) @Max(50)
    Integer maxTabSwitches,

    Boolean isPublished,

    @Size(max = 50, message = "A contest cannot contain more than 50 problems")
    List<@Valid ProblemConfig> problems
) {
    public record ProblemConfig(
        @NotNull UUID problemId,
        @Min(0) @Max(10000) int points,
        @Min(0) @Max(100) int order,
        Integer orderIndex
    ) {
        public int resolvedOrder(int fallback) {
            if (order > 0) return order;
            if (orderIndex != null && orderIndex >= 0) return orderIndex + 1;
            return fallback;
        }
    }
}
