package com.katasphere.auth;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;

@Component
public class AuthRateLimiter {

    private static final int MAX_LOGIN_ATTEMPTS_PER_MIN = 10;
    private static final int MAX_REGISTER_ATTEMPTS_PER_MIN = 5;
    private static final int MAX_OTP_REQUESTS_PER_MIN = 6;
    private static final int MAX_CONTEST_JOIN_ATTEMPTS_PER_MIN = 5;
    private static final long WINDOW_MS = 60_000L;
    private static final long MAX_TRACKED_CLIENTS = 10_000L;

    // Bounded Caffeine caches prevent unbounded memory growth under distributed IP churn
    private final Cache<String, Deque<Long>> loginHistory = buildBucketCache();
    private final Cache<String, Deque<Long>> registerHistory = buildBucketCache();
    private final Cache<String, Deque<Long>> otpHistory = buildBucketCache();
    private final Cache<String, Deque<Long>> contestJoinHistory = buildBucketCache();

    private static Cache<String, Deque<Long>> buildBucketCache() {
        return Caffeine.newBuilder()
            .maximumSize(MAX_TRACKED_CLIENTS)
            .expireAfterAccess(Duration.ofMinutes(5))
            .build();
    }

    public boolean tryAcquireLogin(String clientIp) {
        return checkLimit(loginHistory, clientIp, MAX_LOGIN_ATTEMPTS_PER_MIN);
    }

    public boolean tryAcquireRegister(String clientIp) {
        return checkLimit(registerHistory, clientIp, MAX_REGISTER_ATTEMPTS_PER_MIN);
    }

    public boolean tryAcquireOtp(String clientIp) {
        return checkLimit(otpHistory, clientIp, MAX_OTP_REQUESTS_PER_MIN);
    }

    /** Limits contest access-code guesses per user+contest (5/min) to block brute-force attacks. */
    public boolean tryAcquireContestJoin(String key) {
        return checkLimit(contestJoinHistory, key, MAX_CONTEST_JOIN_ATTEMPTS_PER_MIN);
    }

    private boolean checkLimit(Cache<String, Deque<Long>> cache, String clientIp, int maxAllowed) {
        if (clientIp == null || clientIp.isBlank()) {
            clientIp = "anonymous";
        }

        long now = System.currentTimeMillis();
        Deque<Long> timestamps = cache.get(clientIp, k -> new ArrayDeque<>());

        synchronized (timestamps) {
            while (!timestamps.isEmpty() && now - timestamps.peekFirst() > WINDOW_MS) {
                timestamps.pollFirst();
            }

            if (timestamps.size() >= maxAllowed) {
                return false;
            }

            timestamps.addLast(now);
            return true;
        }
    }
}
