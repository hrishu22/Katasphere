package com.katasphere.college;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface CollegeRepository extends JpaRepository<College, UUID> {

    Optional<College> findByAdminUserId(UUID adminUserId);

    Optional<College> findByCollegeCode(String collegeCode);

    boolean existsByCollegeCode(String collegeCode);

    List<College> findAllByOrderByNameAsc();

    /**
     * Atomically consumes 1 contest quota slot only if remaining quota > 0.
     * Prevents race conditions under concurrent contest creation requests.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE College c SET c.contestsUsed = c.contestsUsed + 1 WHERE c.id = :collegeId AND c.contestsUsed < c.contestQuotaTotal")
    int incrementContestsUsedIfAvailable(@Param("collegeId") UUID collegeId);
}
