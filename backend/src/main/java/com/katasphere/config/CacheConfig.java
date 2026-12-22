package com.katasphere.config;

import com.github.benmanes.caffeine.cache.Caffeine;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.caffeine.CaffeineCache;
import org.springframework.cache.support.SimpleCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;
import java.util.List;

/**
 * Multi-tier in-process Caffeine caching with per-domain TTLs & bounded sizes.
 * Swap CacheManager for RedisCacheManager when scaling horizontally across multiple nodes.
 */
@Configuration
@EnableCaching
public class CacheConfig {

    public static final String PROBLEM_LIST = "problemList";
    public static final String PROBLEM_DETAIL = "problemDetail";
    public static final String PROBLEM_STATS = "problemStats";
    public static final String TAGS = "tags";
    public static final String COLLEGE_SUGGESTIONS = "collegeSuggestions";
    public static final String COLLEGE_PLANS = "collegePlans";
    public static final String COMPANY_CATALOG = "companyCatalog";
    public static final String CONTEST_LEADERBOARD = "contestLeaderboard";
    public static final String USER_DASHBOARD = "userDashboard";
    public static final String POWER_ADMIN_OVERVIEW = "powerAdminOverview";

    @Bean
    public CacheManager cacheManager() {
        SimpleCacheManager manager = new SimpleCacheManager();
        manager.setCaches(List.of(
            buildCache(PROBLEM_LIST, 500, Duration.ofMinutes(10)),
            buildCache(PROBLEM_DETAIL, 500, Duration.ofMinutes(15)),
            buildCache(PROBLEM_STATS, 16, Duration.ofMinutes(30)),
            buildCache(TAGS, 16, Duration.ofMinutes(30)),
            buildCache(COLLEGE_SUGGESTIONS, 128, Duration.ofMinutes(5)),
            buildCache(COLLEGE_PLANS, 8, Duration.ofMinutes(60)),
            buildCache(COMPANY_CATALOG, 64, Duration.ofMinutes(15)),
            buildCache(CONTEST_LEADERBOARD, 256, Duration.ofSeconds(5)),
            buildCache(USER_DASHBOARD, 1000, Duration.ofSeconds(30)),
            buildCache(POWER_ADMIN_OVERVIEW, 4, Duration.ofSeconds(30))
        ));
        return manager;
    }

    private CaffeineCache buildCache(String name, long maxSize, Duration ttl) {
        return new CaffeineCache(
            name,
            Caffeine.newBuilder()
                .maximumSize(maxSize)
                .expireAfterWrite(ttl)
                .recordStats()
                .build()
        );
    }
}
