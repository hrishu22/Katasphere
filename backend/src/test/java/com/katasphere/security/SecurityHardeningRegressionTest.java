package com.katasphere.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.katasphere.auth.AuthDtos;
import com.katasphere.auth.RegisterRequest;
import com.katasphere.auth.TokenProvider;
import com.katasphere.execution.CodeExecutionTracer;
import com.katasphere.execution.dto.TraceDtos;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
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
}
