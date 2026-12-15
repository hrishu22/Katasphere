package com.katasphere.company;

import com.katasphere.auth.CurrentUserResolver;
import com.katasphere.common.ApiResponse;
import com.katasphere.user.User;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/companies")
public class CompanyController {

    private final CompanyService companyService;
    private final CurrentUserResolver currentUserResolver;

    public CompanyController(CompanyService companyService, CurrentUserResolver currentUserResolver) {
        this.companyService = companyService;
        this.currentUserResolver = currentUserResolver;
    }

    @GetMapping
    public ResponseEntity<ApiResponse<List<CompanySummaryDto>>> getCompanies() {
        List<CompanySummaryDto> companies = companyService.getAllCompanies();
        return ResponseEntity.ok(ApiResponse.ok("Company interview sets retrieved", companies));
    }

    @GetMapping("/{slug}")
    public ResponseEntity<ApiResponse<CompanyDetailDto>> getCompanyDetails(
        @PathVariable String slug,
        HttpServletRequest request
    ) {
        User user = currentUserResolver.resolveUser(request);
        CompanyDetailDto detail = companyService.getCompanyDetails(slug, user);
        return ResponseEntity.ok(ApiResponse.ok("Company details retrieved", detail));
    }
}
