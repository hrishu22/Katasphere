package com.katasphere.problem;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

@Repository
public interface TestCaseRepository extends JpaRepository<TestCase, UUID> {
    List<TestCase> findByProblemOrderByPositionAsc(Problem problem);
    List<TestCase> findByProblemAndIsHiddenFalseOrderByPositionAsc(Problem problem);
    List<TestCase> findByProblemIdInAndIsHiddenFalseOrderByPositionAsc(Collection<UUID> problemIds);
    long countByProblem(Problem problem);
    void deleteByProblem(Problem problem);
}
