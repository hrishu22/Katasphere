package com.katasphere.problem;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface ProblemRepository extends JpaRepository<Problem, UUID>, JpaSpecificationExecutor<Problem> {
    Optional<Problem> findBySlug(String slug);

    @Query("SELECT COUNT(p) FROM Problem p WHERE UPPER(p.difficulty) = UPPER(:difficulty)")
    long countByDifficulty(@Param("difficulty") String difficulty);

    @Query("SELECT UPPER(p.difficulty), COUNT(p) FROM Problem p GROUP BY UPPER(p.difficulty)")
    java.util.List<Object[]> countGroupedByDifficulty();

    /** Batched single-query aggregation of problem counts per company tag slug and difficulty. */
    @Query("SELECT LOWER(t.slug), UPPER(p.difficulty), COUNT(DISTINCT p.id) FROM Problem p JOIN p.tags t WHERE LOWER(t.slug) IN :slugs GROUP BY LOWER(t.slug), UPPER(p.difficulty)")
    java.util.List<Object[]> countGroupedByTagSlugAndDifficulty(@Param("slugs") java.util.Collection<String> slugs);

    /** Single-query JOIN FETCH eliminating 1+N lazy tag loads for company problem sets. */
    @Query("SELECT DISTINCT p FROM Problem p LEFT JOIN FETCH p.tags WHERE p.id IN (SELECT p2.id FROM Problem p2 JOIN p2.tags t WHERE LOWER(t.slug) = LOWER(:slug))")
    java.util.List<Problem> findByTagSlugWithTags(@Param("slug") String slug);
}
