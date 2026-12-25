package com.katasphere.auth;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface EmailOtpRepository extends JpaRepository<EmailOtp, UUID> {
    Optional<EmailOtp> findTopByEmailIgnoreCaseAndPurposeOrderByCreatedAtDesc(String email, String purpose);

    /** Acquires a PESSIMISTIC_WRITE row lock on the latest OTP to serialize concurrent brute-force / replay attempts. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT o FROM EmailOtp o WHERE LOWER(o.email) = LOWER(:email) AND o.purpose = :purpose ORDER BY o.createdAt DESC")
    List<EmailOtp> findLatestForUpdate(@Param("email") String email, @Param("purpose") String purpose, Pageable pageable);

    long deleteByExpiresAtBefore(Instant cutoff);
}
