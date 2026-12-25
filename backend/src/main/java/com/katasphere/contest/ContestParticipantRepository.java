package com.katasphere.contest;

import com.katasphere.user.User;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface ContestParticipantRepository extends JpaRepository<ContestParticipant, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT cp FROM ContestParticipant cp JOIN FETCH cp.user WHERE cp.id = :id")
    Optional<ContestParticipant> findByIdForUpdate(@Param("id") UUID id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT cp FROM ContestParticipant cp JOIN FETCH cp.user WHERE cp.contest = :contest AND cp.user = :user")
    Optional<ContestParticipant> findByContestAndUserForUpdate(@Param("contest") Contest contest, @Param("user") User user);

    Optional<ContestParticipant> findByContestAndUser(Contest contest, User user);

    boolean existsByContestAndUser(Contest contest, User user);

    long countByContest(Contest contest);

    long countByContestAndStatus(Contest contest, String status);

    @Query("SELECT cp FROM ContestParticipant cp JOIN FETCH cp.user WHERE cp.contest = :contest ORDER BY cp.totalScore DESC, cp.penaltySeconds ASC")
    List<ContestParticipant> findLeaderboardByContest(@Param("contest") Contest contest);

    @Query("SELECT cp FROM ContestParticipant cp JOIN FETCH cp.contest WHERE cp.user = :user")
    List<ContestParticipant> findByUserWithContest(@Param("user") User user);

    /** Rank = 1 + number of participants strictly ahead (score desc, penalty asc). */
    @Query("SELECT COUNT(cp) FROM ContestParticipant cp WHERE cp.contest = :contest AND (cp.totalScore > :score OR (cp.totalScore = :score AND cp.penaltySeconds < :penalty))")
    long countAhead(@Param("contest") Contest contest, @Param("score") int score, @Param("penalty") int penalty);

    /** Count of distinct (unique) students who have participated across all contests of a college. */
    @Query("SELECT COUNT(DISTINCT cp.user.id) FROM ContestParticipant cp WHERE cp.contest.tenantId = :collegeId OR LOWER(cp.contest.collegeName) = LOWER(:collegeName)")
    long countDistinctUsersByCollege(@Param("collegeId") UUID collegeId, @Param("collegeName") String collegeName);

    @Query("SELECT cp FROM ContestParticipant cp JOIN FETCH cp.user JOIN FETCH cp.contest ORDER BY cp.totalScore DESC, cp.penaltySeconds ASC")
    List<ContestParticipant> findAllWithUserAndContest();

    @Query("SELECT cp FROM ContestParticipant cp JOIN FETCH cp.user WHERE cp.contest.id IN :contestIds ORDER BY cp.totalScore DESC, cp.penaltySeconds ASC")
    List<ContestParticipant> findLeaderboardByContestIds(@Param("contestIds") java.util.Collection<UUID> contestIds);

    @Query("SELECT cp.contest.id, COUNT(cp) FROM ContestParticipant cp WHERE cp.contest.id IN :contestIds GROUP BY cp.contest.id")
    List<Object[]> countByContestIds(@Param("contestIds") java.util.Collection<UUID> contestIds);
}
