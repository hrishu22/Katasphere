package com.katasphere.auth;

import com.katasphere.user.User;
import com.katasphere.user.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * Single centralized component for resolving the authenticated User or User ID
 * from either a validated Bearer token (request attribute) or HTTP session.
 */
@Component
public class CurrentUserResolver {

    private final UserRepository userRepository;

    public CurrentUserResolver(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    public UUID resolveUserId(HttpServletRequest request) {
        if (request == null) return null;
        Object attrUserId = request.getAttribute("USER_ID");
        if (attrUserId instanceof UUID uuid) {
            return uuid;
        }
        HttpSession session = request.getSession(false);
        if (session != null && session.getAttribute("USER_ID") instanceof UUID sessionUserId) {
            return sessionUserId;
        }
        return null;
    }

    public User resolveUser(HttpServletRequest request) {
        UUID userId = resolveUserId(request);
        if (userId == null) return null;
        return userRepository.findById(userId).orElse(null);
    }

    public boolean isPowerUser(User user) {
        return user != null && (
            "POWER_USER".equalsIgnoreCase(user.getRole())
            || PowerUserInitializer.POWER_USER_EMAIL.equalsIgnoreCase(user.getEmail())
        );
    }
}
