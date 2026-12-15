package com.katasphere.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class AuthControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void shouldRequireMatchingOtpToRegisterAndAuthenticateUser() throws Exception {
        // 1. Send registration OTP
        AuthDtos.SendOtpRequest otpReq = new AuthDtos.SendOtpRequest("test@katasphere.io", "REGISTER");
        MvcResult otpResult = mockMvc.perform(post("/api/v1/auth/otp/send")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(otpReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.devOtp").isNotEmpty())
                .andReturn();

        JsonNode otpJson = objectMapper.readTree(otpResult.getResponse().getContentAsString());
        String validOtp = otpJson.path("data").path("devOtp").asText();
        String wrongOtp = "000000".equals(validOtp) ? "111111" : "000000";

        // 2. Register with WRONG OTP -> must fail and NOT create user
        RegisterRequest badOtpReq = new RegisterRequest("Test User", "test@katasphere.io", "password123", wrongOtp);
        mockMvc.perform(post("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(badOtpReq)))
                .andExpect(status().isBadRequest());

        // 3. Register with VALID OTP -> succeeds and normal user must NOT be Pro/Premium
        RegisterRequest registerReq = new RegisterRequest("Test User", "test@katasphere.io", "password123", validOtp);
        MvcResult registerResult = mockMvc.perform(post("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(registerReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.user.email").value("test@katasphere.io"))
                .andExpect(jsonPath("$.data.user.name").value("Test User"))
                .andExpect(jsonPath("$.data.user.role").value("USER"))
                .andExpect(jsonPath("$.data.user.isPremium").value(false))
                .andReturn();

        MockHttpSession session = (MockHttpSession) registerResult.getRequest().getSession(false);

        // 4. Access /api/v1/auth/me with session
        mockMvc.perform(get("/api/v1/auth/me").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.email").value("test@katasphere.io"))
                .andExpect(jsonPath("$.data.isPremium").value(false));

        // 5. Attempt duplicate registration -> should fail with 400
        mockMvc.perform(post("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(registerReq)))
                .andExpect(status().isBadRequest());

        // 6. Login with correct credentials
        LoginRequest loginReq = new LoginRequest("test@katasphere.io", "password123", false);
        mockMvc.perform(post("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(loginReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.user.email").value("test@katasphere.io"));

        // 7. Login with invalid password
        LoginRequest badLogin = new LoginRequest("test@katasphere.io", "wrongpass", false);
        mockMvc.perform(post("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(badLogin)))
                .andExpect(status().isBadRequest());

        // 8. Login via Email OTP
        AuthDtos.SendOtpRequest loginOtpSend = new AuthDtos.SendOtpRequest("test@katasphere.io", "LOGIN");
        MvcResult loginOtpResult = mockMvc.perform(post("/api/v1/auth/otp/send")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(loginOtpSend)))
                .andExpect(status().isOk())
                .andReturn();

        String loginOtp = objectMapper.readTree(loginOtpResult.getResponse().getContentAsString())
                .path("data").path("devOtp").asText();

        AuthDtos.OtpLoginRequest otpLoginReq = new AuthDtos.OtpLoginRequest("test@katasphere.io", loginOtp, false);
        mockMvc.perform(post("/api/v1/auth/login/otp")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(otpLoginReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.user.email").value("test@katasphere.io"));
    }

    @Test
    void unauthenticatedAuthMeShouldReturnOkWithNullData() throws Exception {
        mockMvc.perform(get("/api/v1/auth/me"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data").doesNotExist());
    }
}
