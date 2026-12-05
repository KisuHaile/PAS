using System.Globalization;
using Application.Features.Compliance.Audits.Dtos;
using MediatR;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAuditReport;

public class GetComplianceAuditReportExportHandler : IRequestHandler<GetComplianceAuditReportExportQuery, Result<ComplianceAuditReportExportDto>>
{
    private readonly IApplicationDbContext _context;

    public GetComplianceAuditReportExportHandler(IApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<Result<ComplianceAuditReportExportDto>> Handle(
        GetComplianceAuditReportExportQuery request,
        CancellationToken cancellationToken)
    {
        var resolvedResult = ComplianceAuditReportPeriodHelper.Resolve(
            request.Period,
            request.FromDate,
            request.ToDate);

        if (!resolvedResult.Succeeded || resolvedResult.Data == null)
        {
            return Result<ComplianceAuditReportExportDto>.Failure(resolvedResult.Errors);
        }

        var resolved = resolvedResult.Data;
        var matchingQuery = ComplianceAuditReportPeriodHelper.BuildMatchingAuditsQuery(_context, resolved);

        var audits = await matchingQuery
            .Select(a => new ComplianceAuditReportItemDto
            {
                Id = a.Id,
                Reference = a.Reference,
                Title = a.Title,
                Scope = a.Scope,
                Status = a.Status,
                LeadAuditorName = a.LeadAuditorName,
                EffectiveDate = a.Status == ComplianceAudit.StatusCompleted
                    ? a.CompletedDate!.Value
                    : (a.PlannedStartDate != DateTime.MinValue ? a.PlannedStartDate : a.CreatedAt),
                PlannedStartDate = a.PlannedStartDate,
                CompletedDate = a.CompletedDate,
                CreatedAt = a.CreatedAt,
                Findings = a.Findings
            })
            .OrderByDescending(a => a.EffectiveDate)
            .ThenByDescending(a => a.Reference)
            .ToListAsync(cancellationToken);

        var plannedCount = audits.Count(a => a.Status == ComplianceAudit.StatusPlanned);
        var inProgressCount = audits.Count(a => a.Status == ComplianceAudit.StatusInProgress);
        var completedCount = audits.Count(a => a.Status == ComplianceAudit.StatusCompleted);
        var stillOpenCount = plannedCount + inProgressCount;

        var findings = audits
            .Where(a => a.Status == ComplianceAudit.StatusCompleted
                        && a.CompletedDate.HasValue
                        && !string.IsNullOrWhiteSpace(a.Findings))
            .OrderByDescending(a => a.CompletedDate!.Value)
            .ThenByDescending(a => a.Reference)
            .Select(a => new ComplianceAuditFindingDto
            {
                AuditId = a.Id,
                Reference = a.Reference,
                Title = a.Title,
                Scope = a.Scope,
                LeadAuditorName = a.LeadAuditorName,
                PlannedStartDate = a.PlannedStartDate,
                CompletedDate = a.CompletedDate!.Value,
                Findings = a.Findings!.Trim()
            })
            .ToList();

        return Result<ComplianceAuditReportExportDto>.Success(new ComplianceAuditReportExportDto
        {
            Period = resolved.PeriodKey,
            PeriodLabel = resolved.PeriodLabel,
            FromDateEat = resolved.FromEatDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            ToDateEat = resolved.ToEatDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            GeneratedAtUtc = DateTime.UtcNow,
            TotalCount = audits.Count,
            PlannedCount = plannedCount,
            InProgressCount = inProgressCount,
            CompletedCount = completedCount,
            StillOpenCount = stillOpenCount,
            Audits = audits,
            Findings = findings
        });
    }
}
