package com.katasphere.company;

import com.katasphere.config.CacheConfig;
import com.katasphere.problem.Problem;
import com.katasphere.problem.ProblemRepository;
import com.katasphere.tag.Tag;
import com.katasphere.user.User;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
public class CompanyService {

    private final ProblemRepository problemRepository;

    private static final List<CompanyMeta> KNOWN_COMPANIES = List.of(
        new CompanyMeta("Google", "google", "#4285F4", "Google SDE-1 interviews emphasize data structures, edge cases, clean code, and time/space complexity.", "1 Technical Screen + 3 Onsite DSA Rounds"),
        new CompanyMeta("Amazon", "amazon", "#FF9900", "Amazon technical rounds test arrays, trees, heaps, and Leadership Principles applied to engineering trade-offs.", "Online Assessment (OA) + 3 Onsite Rounds"),
        new CompanyMeta("Meta", "meta", "#0668E1", "Meta focuses on rapid problem-solving, binary search, sliding windows, and writing clean, optimal code under time pressure.", "1 Technical Screen + 2 Onsite Coding Rounds"),
        new CompanyMeta("Microsoft", "microsoft", "#00A4EF", "Microsoft interviews emphasize arrays, strings, tree traversals, and dynamic programming fundamentals.", "Codility OA + 4 Technical Rounds"),
        new CompanyMeta("Apple", "apple", "#A2AAAD", "Apple software engineering evaluations stress linked lists, binary trees, algorithms, and modular design.", "Recruiter Screen + 2 Technical Interviews"),
        new CompanyMeta("Uber", "uber", "#000000", "Uber SDE-1 rounds evaluate algorithmic efficiency, heaps, graphs, and two-pointer solutions.", "CodeSignal OA + 3 Algorithm Rounds"),
        new CompanyMeta("Bloomberg", "bloomberg", "#9333EA", "Bloomberg interviews focus heavily on hash tables, stacks, queues, and tree traversals.", "Phone Screen + 2 Onsite Rounds"),
        new CompanyMeta("Netflix", "netflix", "#E50914", "Netflix prioritizes high-performance algorithms, system thinking, and deep computer science fundamentals.", "Technical Screen + 2 High-Bar Rounds")
    );

    private static final List<String> KNOWN_COMPANY_SLUGS = KNOWN_COMPANIES.stream()
        .map(CompanyMeta::slug)
        .toList();

    private static final Map<String, CompanyMeta> COMPANY_BY_SLUG = buildCompanyMap();

    private static Map<String, CompanyMeta> buildCompanyMap() {
        Map<String, CompanyMeta> map = new HashMap<>();
        for (CompanyMeta m : KNOWN_COMPANIES) {
            map.put(m.slug().toLowerCase(Locale.ROOT), m);
        }
        return Collections.unmodifiableMap(map);
    }

    public CompanyService(ProblemRepository problemRepository) {
        this.problemRepository = problemRepository;
    }

    @Cacheable(cacheNames = CacheConfig.COMPANY_CATALOG, key = "'all'")
    @Transactional(readOnly = true)
    public List<CompanySummaryDto> getAllCompanies() {
        // Single batched GROUP BY query replaces 8 sequential queries + 24 stream passes
        Map<String, int[]> countsBySlug = new HashMap<>(KNOWN_COMPANIES.size() * 2);
        for (Object[] row : problemRepository.countGroupedByTagSlugAndDifficulty(KNOWN_COMPANY_SLUGS)) {
            if (row == null || row.length < 3 || row[0] == null) continue;
            String slug = row[0].toString().toLowerCase(Locale.ROOT);
            String diff = row[1] != null ? row[1].toString().toUpperCase(Locale.ROOT) : "";
            int cnt = ((Number) row[2]).intValue();
            int[] buckets = countsBySlug.computeIfAbsent(slug, k -> new int[3]); // [easy, medium, hard]
            switch (diff) {
                case "EASY" -> buckets[0] += cnt;
                case "MEDIUM" -> buckets[1] += cnt;
                case "HARD" -> buckets[2] += cnt;
                default -> {}
            }
        }

        List<CompanySummaryDto> result = new ArrayList<>(KNOWN_COMPANIES.size());
        for (CompanyMeta meta : KNOWN_COMPANIES) {
            int[] b = countsBySlug.getOrDefault(meta.slug(), new int[3]);
            int easy = b[0], medium = b[1], hard = b[2];
            result.add(new CompanySummaryDto(
                meta.name(),
                meta.slug(),
                meta.accentColor(),
                meta.description(),
                meta.interviewRounds(),
                easy + medium + hard,
                easy,
                medium,
                hard,
                true // Premium feature
            ));
        }

        return result;
    }

    @Cacheable(
        cacheNames = CacheConfig.COMPANY_CATALOG,
        key = "'detail:' + (#slug != null ? #slug.toLowerCase() : '') + ':' + (#user != null && (#user.premium || 'PREMIUM'.equalsIgnoreCase(#user.role)))"
    )
    @Transactional(readOnly = true)
    public CompanyDetailDto getCompanyDetails(String slug, User user) {
        String key = slug != null ? slug.trim().toLowerCase(Locale.ROOT) : "";
        CompanyMeta meta = COMPANY_BY_SLUG.get(key);
        if (meta == null) {
            throw new IllegalArgumentException("Company not found with slug: " + slug);
        }

        // Single JOIN FETCH query eliminates 1+N lazy tag loads
        List<Problem> problems = problemRepository.findByTagSlugWithTags(meta.slug());
        int easy = 0, medium = 0, hard = 0;
        for (Problem p : problems) {
            String d = p.getDifficulty() != null ? p.getDifficulty().toUpperCase(Locale.ROOT) : "";
            switch (d) {
                case "EASY" -> easy++;
                case "MEDIUM" -> medium++;
                case "HARD" -> hard++;
                default -> {}
            }
        }

        CompanySummaryDto summary = new CompanySummaryDto(
            meta.name(),
            meta.slug(),
            meta.accentColor(),
            meta.description(),
            meta.interviewRounds(),
            problems.size(),
            easy,
            medium,
            hard,
            true
        );

        boolean isUserPremium = user != null &&
            (user.isPremium() || "PREMIUM".equalsIgnoreCase(user.getRole()));

        List<CompanyProblemDto> problemDtos = new ArrayList<>(problems.size());
        int previewUnlockedCount = 2; // Allow free users to preview first 2 questions

        int index = 0;
        for (Problem problem : problems) {
            index++;
            boolean isLocked = !isUserPremium && index > previewUnlockedCount;
            int frequency = Math.min(99, Math.max(65, 95 - (index * 4)));
            String round = switch (index % 4) {
                case 1 -> "Online Assessment (OA)";
                case 2 -> "Technical Phone Screen";
                case 3 -> "Onsite Round 1 (DSA)";
                default -> "Onsite Round 2 (Algorithms)";
            };

            List<String> tags = problem.getTags().stream().map(Tag::getName).toList();

            problemDtos.add(new CompanyProblemDto(
                problem.getId() != null ? problem.getId().toString() : "",
                problem.getSlug(),
                problem.getTitle(),
                problem.getDifficulty(),
                frequency,
                round,
                tags,
                isLocked
            ));
        }

        return new CompanyDetailDto(summary, isUserPremium, problemDtos);
    }

    private record CompanyMeta(
        String name,
        String slug,
        String accentColor,
        String description,
        String interviewRounds
    ) {}
}
