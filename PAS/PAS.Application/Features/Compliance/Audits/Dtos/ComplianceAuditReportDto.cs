using Application.Common.Models;

namespace Application.Features.Compliance.Audits.Dtos;

public class ComplianceAuditReportDto
{
    public string Period { get; set; } = string.Empty;
    public string PeriodLabel { get; set; } = string.Empty;
    public string FromDateEat { get; set; } = string.Empty;
    public string ToDateEat { get; set; } = string.Empty;
    public DateTime GeneratedAtUtc { get; set; }
    public int TotalCount { get; set; }
    public int PlannedCount { get; set; }
    public int InProgressCount { get; set; }
    public int CompletedCount { get; set; }
    public int StillOpenCount { get; set; }
    public List<ComplianceAuditMonthlyCountDto> CompletedByMonth { get; set; } = new();
    public PaginatedList<ComplianceAuditFindingDto> Findings { get; set; } = new(new List<ComplianceAuditFindingDto>(), 0, 1, 10);
}

public class ComplianceAuditMonthlyCountDto
{
    public string MonthKey { get; set; } = string.Empty;
    public string MonthLabel { get; set; } = string.Empty;
    public int CompletedCount { get; set; }
}

public class ComplianceAuditFindingDto
{
    public Guid AuditId { get; set; }
    public string Reference { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Scope { get; set; } = string.Empty;
    public string LeadAuditorName { get; set; } = string.Empty;
    public DateTime PlannedStartDate { get; set; }
    public DateTime CompletedDate { get; set; }
    public string Findings { get; set; } = string.Empty;
}

public class ComplianceAuditReportExportDto
{
    public string Period { get; set; } = string.Empty;
    public string PeriodLabel { get; set; } = string.Empty;
    public string FromDateEat { get; set; } = string.Empty;
    public string ToDateEat { get; set; } = string.Empty;
    public DateTime GeneratedAtUtc { get; set; }
    public int TotalCount { get; set; }
    public int PlannedCount { get; set; }
    public int InProgressCount { get; set; }
    public int CompletedCount { get; set; }
    public int StillOpenCount { get; set; }
    public List<ComplianceAuditReportItemDto> Audits { get; set; } = new();
    public List<ComplianceAuditFindingDto> Findings { get; set; } = new();
}

public class ComplianceAuditReportItemDto
{
    public Guid Id { get; set; }
    public string Reference { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Scope { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string LeadAuditorName { get; set; } = string.Empty;
    public DateTime EffectiveDate { get; set; }
    public DateTime PlannedStartDate { get; set; }
    public DateTime? CompletedDate { get; set; }
    public DateTime CreatedAt { get; set; }
    public string? Findings { get; set; }
}
