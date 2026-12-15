package com.katasphere.auth;

import com.katasphere.user.User;
import com.katasphere.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Optional;

@Component
public class PowerUserInitializer {

    private static final Logger log = LoggerFactory.getLogger(PowerUserInitializer.class);
    public static final String POWER_USER_EMAIL = "hrishu22@gmail.com";

    private final UserRepository userRepository;
    private final AuthIdentityRepository authIdentityRepository;
    private final PasswordEncoder passwordEncoder;
    private final TransactionTemplate transactionTemplate;
    private final Environment environment;

    @Value("${katasphere.auth.power-user-initial-password:${KATASPHERE_POWER_USER_PASSWORD:}}")
    private String configuredInitialPassword;

    public PowerUserInitializer(
        UserRepository userRepository,
        AuthIdentityRepository authIdentityRepository,
        PasswordEncoder passwordEncoder,
        TransactionTemplate transactionTemplate,
        Environment environment
    ) {
        this.userRepository = userRepository;
        this.authIdentityRepository = authIdentityRepository;
        this.passwordEncoder = passwordEncoder;
        this.transactionTemplate = transactionTemplate;
        this.environment = environment;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void ensurePowerUserExists() {
        Thread initThread = new Thread(() -> {
            try {
                boolean isLocalOrTest = environment.acceptsProfiles(Profiles.of("local", "test"));
                String effectiveSeedPassword = (configuredInitialPassword != null && !configuredInitialPassword.isBlank())
                    ? configuredInitialPassword
                    : (isLocalOrTest ? "password123" : null);

                transactionTemplate.executeWithoutResult(status -> {
                    Optional<User> existing = userRepository.findByEmailIgnoreCase(POWER_USER_EMAIL);
                    if (existing.isPresent()) {
                        User user = existing.get();
                        if (!"POWER_USER".equalsIgnoreCase(user.getRole())) {
                            user.setRole("POWER_USER");
                            userRepository.save(user);
                            log.info("Upgraded existing account {} to POWER_USER role", POWER_USER_EMAIL);
                        }
                        if (effectiveSeedPassword != null
                            && authIdentityRepository.findByUserAndProvider(user, "LOCAL").isEmpty()) {
                            AuthIdentity identity = new AuthIdentity(
                                user,
                                "LOCAL",
                                null,
                                passwordEncoder.encode(effectiveSeedPassword)
                            );
                            authIdentityRepository.save(identity);
                        }
                    } else if (effectiveSeedPassword != null) {
                        User owner = new User("Hrishikesh (Platform Owner)", POWER_USER_EMAIL, null);
                        owner.setRole("POWER_USER");
                        owner = userRepository.save(owner);
                        AuthIdentity identity = new AuthIdentity(
                            owner,
                            "LOCAL",
                            null,
                            passwordEncoder.encode(effectiveSeedPassword)
                        );
                        authIdentityRepository.save(identity);
                        log.info("Seeded Power User owner account {}", POWER_USER_EMAIL);
                    } else {
                        log.info("Skipping default password seeding for {} in production (set KATASPHERE_POWER_USER_PASSWORD or sign in via Google/OTP).", POWER_USER_EMAIL);
                    }
                });
            } catch (Exception e) {
                log.warn("Could not initialize Power User {}: {}", POWER_USER_EMAIL, e.getMessage());
            }
        }, "katasphere-power-user-init");
        initThread.setDaemon(true);
        initThread.start();
    }
}
