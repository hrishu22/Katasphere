package com.katasphere.problem.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;

public record CreateProblemRequest(
    @Size(max = 150)
    String slug,

    @NotBlank(message = "Title is required")
    @Size(max = 255)
    String title,

    @NotBlank(message = "Description is required")
    @Size(max = 50000)
    String description,

    @NotBlank(message = "Difficulty is required")
    @Pattern(regexp = "EASY|MEDIUM|HARD", message = "Difficulty must be EASY, MEDIUM, or HARD")
    String difficulty,

    @NotBlank(message = "Constraints are required")
    @Size(max = 10000)
    String constraintsText,

    @Size(max = 5000) String inputFormat,
    @Size(max = 5000) String outputFormat,
    @Size(max = 20) List<String> tags,
    Map<String, String> starterCode,
    @Size(max = 20) List<ExampleInput> examples,
    @Size(max = 100) List<TestCaseInput> testCases
) {
    public record ExampleInput(
        int position,
        String input,
        String expectedOutput,
        String explanation
    ) {}

    public record TestCaseInput(
        int position,
        String input,
        String expectedOutput,
        boolean isHidden
    ) {}
}
