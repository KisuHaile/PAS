using System.Globalization;
using Application.Features.Compliance.Audits.Dtos;
using MediatR;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAuditReport;

public class GetComplianceAuditReportHandler : IRequestHandler<GetComplianceAuditReportQuery, Result<ComplianceAuditReportDto>>
{
    private readonly IApplicationDbContext _context;

    public GetComplianceAuditReportHandler(IApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<Result<ComplianceAuditReportDto>> Handle(
        GetComplianceAuditReportQuery request,
        CancellationToken cancellationToken)
    {
        var resolvedResult = ComplianceAuditReportPeriodHelper.Resolve(
            request.Period,
            request.FromDate,
            request.ToDate);

        if (!resolvedResult.Succeeded || resolvedResult.Data == null)
        {
            return Result<ComplianceAuditReportDto>.Failure(resolvedResult.Errors);
        }

        var resolved = resolvedResult.Data;
        var matchingQuery = ComplianceAuditReportPeriodHelper.BuildMatchingAuditsQuery(_context, resolved);

        var statusCounts = await matchingQuery
            .GroupBy(a => a.Status)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToListAsync(cancellationToken);

        var plannedCount = statusCounts.FirstOrDefault(x => x.Status == ComplianceAudit.StatusPlanned)?.Count ?? 0;
        var inProgressCount = statusCounts.FirstOrDefault(x => x.Status == ComplianceAudit.StatusInProgress)?.Count ?? 0;
        var completedCount = statusCounts.FirstOrDefault(x => x.Status == ComplianceAudit.StatusCompleted)?.Count ?? 0;
        var stillOpenCount = plannedCount + inProgressCount;
        var totalCount = stillOpenCount + completedCount;

        var completedDates = await matchingQuery
            .Where(a => a.Status == ComplianceAudit.StatusCompleted && a.CompletedDate.HasValue)
            .Select(a => a.CompletedDate!.Value)
            .ToListAsync(cancellationToken);

        var completedByEatMonth = completedDates
            .GroupBy(ComplianceAuditReportPeriodHelper.ToEatYearMonth)
            .ToDictionary(g => g.Key, g => g.Count());

        var monthlyBuckets = ComplianceAuditReportPeriodHelper
            .EnumerateMonths(resolved.FromEatDate, resolved.ToEatDate)
            .Select(m => new ComplianceAuditMonthlyCountDto
            {
                MonthKey = m.MonthKey,
                MonthLabel = m.MonthLabel,
                CompletedCount = completedByEatMonth.GetValueOrDefault((m.Year, m.Month), 0)
            })
            .ToList();

        var pageNumber = request.PageNumber < 1 ? 1 : request.PageNumber;
        var pageSize = request.PageSize < 1 ? 10 : Math.Min(request.PageSize, 100);

        var findingsQuery = matchingQuery
            .Where(a => a.Status == ComplianceAudit.StatusCompleted
                        && a.CompletedDate.HasValue
                        && a.Findings != null
                        && a.Findings.Trim() != string.Empty)
            .OrderByDescending(a => a.CompletedDate)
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
                Findings = a.Findings!
            });

        var findingsPage = await PaginatedList<ComplianceAuditFindingDto>.CreateAsync(
            findingsQuery,
            pageNumber,
            pageSize);

        return Result<ComplianceAuditReportDto>.Success(new ComplianceAuditReportDto
        {
            Period = resolved.PeriodKey,
            PeriodLabel = resolved.PeriodLabel,
            FromDateEat = resolved.FromEatDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            ToDateEat = resolved.ToEatDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            GeneratedAtUtc = DateTime.UtcNow,
            TotalCount = totalCount,
            PlannedCount = plannedCount,
            InProgressCount = inProgressCount,
            CompletedCount = completedCount,
            StillOpenCount = stillOpenCount,
            CompletedByMonth = monthlyBuckets,
            Findings = findingsPage
        });
    }
}
