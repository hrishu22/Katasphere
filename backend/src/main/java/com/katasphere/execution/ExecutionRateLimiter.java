package com.katasphere.execution;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;

/**
 * Bounded sliding-window rate limiter backed by Caffeine.
 * Protects execution and submission endpoints against abuse and DoS surges without unbounded map growth.
 */
@Component
public class ExecutionRateLimiter {

    public enum ExecutionType {
        RUN(20),
        SUBMIT(10);

        private final int maxPerMinute;

        ExecutionType(int maxPerMinute) {
            this.maxPerMinute = maxPerMinute;
        }

        public int getMaxPerMinute() {
            return maxPerMinute;
        }
    }

    public record RateLimitResult(
        boolean allowed,
        int limit,
        int remaining,
        long resetSeconds
    ) {}

    private static final long WINDOW_MS = 60_000L;

    private final Cache<String, Deque<Long>> requestHistory = Caffeine.newBuilder()
        .maximumSize(20_000)
        .expireAfterAccess(Duration.ofMinutes(5))
        .build();

    public RateLimitResult tryAcquire(String clientIdentifier, ExecutionType type) {
        if (clientIdentifier == null || clientIdentifier.isBlank()) {
            clientIdentifier = "anonymous";
        }

        int limit = type != null ? type.getMaxPerMinute() : ExecutionType.RUN.getMaxPerMinute();
        String bucketKey = (type != null ? type.name() : "RUN") + ":" + clientIdentifier;
        long now = System.currentTimeMillis();

        Deque<Long> timestamps = requestHistory.get(bucketKey, k -> new ArrayDeque<>());

        synchronized (timestamps) {
            while (!timestamps.isEmpty() && now - timestamps.peekFirst() > WINDOW_MS) {
                timestamps.pollFirst();
            }

            int currentCount = timestamps.size();
            long oldestTimestamp = timestamps.isEmpty() ? now : timestamps.peekFirst();
            long resetSeconds = Math.max(1L, (WINDOW_MS - (now - oldestTimestamp)) / 1000L);

            if (currentCount >= limit) {
                return new RateLimitResult(false, limit, 0, resetSeconds);
            }

            timestamps.addLast(now);
            int remaining = Math.max(0, limit - (currentCount + 1));
            return new RateLimitResult(true, limit, remaining, resetSeconds);
        }
    }

    public boolean tryAcquire(String clientIdentifier) {
        return tryAcquire(clientIdentifier, ExecutionType.RUN).allowed();
    }

    public int getMaxRequestsPerMinute() {
        return ExecutionType.RUN.getMaxPerMinute();
    }

    public int getMaxSubmissionsPerMinute() {
        return ExecutionType.SUBMIT.getMaxPerMinute();
    }
}
