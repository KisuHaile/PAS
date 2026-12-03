using Application.Common.Mappings;
using Application.Features.Common.DocumentAttachments.Dtos;
using AutoMapper;

namespace Application.Features.Compliance.Audits.Dtos;

public class ComplianceAuditDto : IMapFrom<ComplianceAudit>
{
    public Guid Id { get; set; }
    public string Reference { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Scope { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string LeadAuditorName { get; set; } = string.Empty;
    public DateTime PlannedStartDate { get; set; }
    public DateTime DueDate { get; set; }
    public DateTime? CompletedDate { get; set; }
    public string? Findings { get; set; }
    public Guid CreatedById { get; set; }
    public string CreatedByName { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public bool IsOverdue { get; set; }

    public void Mapping(Profile profile)
    {
        profile.CreateMap<ComplianceAudit, ComplianceAuditDto>()
            .ForMember(d => d.CreatedByName, opt => opt.Ignore())
            .ForMember(d => d.IsOverdue, opt => opt.Ignore());

        profile.CreateMap<ComplianceAudit, ComplianceAuditDetailDto>()
            .ForMember(d => d.CreatedByName, opt => opt.Ignore())
            .ForMember(d => d.IsOverdue, opt => opt.Ignore())
            .ForMember(d => d.LinkedDocuments, opt => opt.Ignore())
            .ForMember(d => d.AuditHistory, opt => opt.Ignore());
    }
}

public class ComplianceAuditDetailDto : ComplianceAuditDto
{
    public List<DocumentAttachmentDto> LinkedDocuments { get; set; } = new();
    public List<ComplianceAuditHistoryDto> AuditHistory { get; set; } = new();
}

public class ComplianceAuditHistoryDto
{
    public DateTime Date { get; set; }
    public string Action { get; set; } = string.Empty;
    public string PerformedBy { get; set; } = string.Empty;
}

public class ComplianceAuditSummaryDto
{
    public int TotalCount { get; set; }
    public int PlannedCount { get; set; }
    public int InProgressCount { get; set; }
    public int PendingCount { get; set; }
    public int CompletedCount { get; set; }
    public int OverdueCount { get; set; }
}
