package com.katasphere.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Configuration
public class CorsConfig {

    private final Environment environment;

    @Value("${katasphere.cors.allowed-origins:${CORS_ALLOWED_ORIGINS:${FRONTEND_URL:https://katasphere.vercel.app}}}")
    private String allowedOrigins;

    public CorsConfig(Environment environment) {
        this.environment = environment;
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        Set<String> origins = new LinkedHashSet<>();

        // Exact production frontend origin (never wildcard *.vercel.app / *.onrender.com with credentials!)
        origins.add("https://katasphere.vercel.app");

        // Allow local dev origins only in non-prod profiles
        if (environment.acceptsProfiles(Profiles.of("local", "test", "default"))) {
            origins.add("http://localhost:3000");
            origins.add("http://localhost:3001");
            origins.add("http://127.0.0.1:3000");
        }

        if (allowedOrigins != null && !allowedOrigins.isBlank()) {
            Arrays.stream(allowedOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty() && !s.equals("*") && !s.equals("https://*.vercel.app") && !s.equals("https://*.onrender.com"))
                .forEach(origins::add);
        }

        configuration.setAllowedOrigins(List.copyOf(origins));
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("Authorization", "Content-Type", "X-Requested-With", "Accept", "Origin", "X-XSRF-TOKEN", "X-Auth-Token", "X-Admin-Key"));
        configuration.setExposedHeaders(List.of("X-XSRF-TOKEN", "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset"));
        configuration.setAllowCredentials(true);
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
