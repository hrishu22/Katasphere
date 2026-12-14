package com.katasphere.problem;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.katasphere.problem.dto.CreateProblemRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.io.Resource;
import org.springframework.core.io.ResourceLoader;
import org.springframework.stereotype.Component;

import java.io.InputStream;
import java.util.List;

@Component
public class ProblemDataInitializer {

    private static final Logger log = LoggerFactory.getLogger(ProblemDataInitializer.class);

    private final ProblemAdminService problemAdminService;
    private final ProblemTestCaseInitializer testCaseInitializer;
    private final ProblemRepository problemRepository;
    private final TestCaseRepository testCaseRepository;
    private final ResourceLoader resourceLoader;
    private final ObjectMapper objectMapper;

    public ProblemDataInitializer(
        ProblemAdminService problemAdminService,
        ProblemTestCaseInitializer testCaseInitializer,
        ProblemRepository problemRepository,
        TestCaseRepository testCaseRepository,
        ResourceLoader resourceLoader,
        ObjectMapper objectMapper
    ) {
        this.problemAdminService = problemAdminService;
        this.testCaseInitializer = testCaseInitializer;
        this.problemRepository = problemRepository;
        this.testCaseRepository = testCaseRepository;
        this.resourceLoader = resourceLoader;
        this.objectMapper = objectMapper;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void initializeCatalogProblems() {
        // Run asynchronously on a daemon thread so auth/API requests never block or time out during cold start
        Thread initThread = new Thread(() -> {
            try {
                Resource resource = resourceLoader.getResource("classpath:problems/catalog.json");
                if (resource.exists()) {
                    try (InputStream is = resource.getInputStream()) {
                        List<CreateProblemRequest> problems = objectMapper.readValue(
                            is,
                            new TypeReference<List<CreateProblemRequest>>() {}
                        );

                        long existingCount = problemRepository.count();
                        if (existingCount < problems.size()) {
                            for (CreateProblemRequest req : problems) {
                                problemAdminService.createOrUpdateProblem(req);
                            }
                            log.info("Successfully ingested {} problems from catalog.json", problems.size());
                        } else {
                            log.info("Catalog already populated ({} problems); skipping startup re-ingestion.", existingCount);
                        }
                    }
                } else {
                    log.info("No problems/catalog.json found; skipping auto-import.");
                }

                // Seed multi-case test suites only if missing
                if (testCaseRepository.count() == 0) {
                    testCaseInitializer.seedAllTestCases();
                }
            } catch (Exception e) {
                log.warn("Could not auto-import catalog.json or seed test cases: {}", e.getMessage());
            }
        }, "katasphere-catalog-init");
        initThread.setDaemon(true);
        initThread.start();
    }
}
