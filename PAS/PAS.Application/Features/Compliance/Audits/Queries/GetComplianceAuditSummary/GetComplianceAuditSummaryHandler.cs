using Application.Features.Compliance.Audits.Dtos;
using MediatR;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAuditSummary;

public class GetComplianceAuditSummaryHandler : IRequestHandler<GetComplianceAuditSummaryQuery, Result<ComplianceAuditSummaryDto>>
{
    private readonly IApplicationDbContext _context;

    public GetComplianceAuditSummaryHandler(IApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<Result<ComplianceAuditSummaryDto>> Handle(GetComplianceAuditSummaryQuery request, CancellationToken cancellationToken)
    {
        var baseQuery = _context.ComplianceAudits
            .Where(a => !a.IsDeleted)
            .AsNoTracking();

        var todayUtc = DateTime.UtcNow.Date;

        var totalCount = await baseQuery.CountAsync(cancellationToken);
        var plannedCount = await baseQuery.CountAsync(a => a.Status == ComplianceAudit.StatusPlanned, cancellationToken);
        var inProgressCount = await baseQuery.CountAsync(a => a.Status == ComplianceAudit.StatusInProgress, cancellationToken);
        var completedCount = await baseQuery.CountAsync(a => a.Status == ComplianceAudit.StatusCompleted, cancellationToken);
        var overdueCount = await baseQuery.CountAsync(
            a => a.Status != ComplianceAudit.StatusCompleted && a.DueDate < todayUtc,
            cancellationToken);

        var summary = new ComplianceAuditSummaryDto
        {
            TotalCount = totalCount,
            PlannedCount = plannedCount,
            InProgressCount = inProgressCount,
            PendingCount = plannedCount + inProgressCount,
            CompletedCount = completedCount,
            OverdueCount = overdueCount
        };

        return Result<ComplianceAuditSummaryDto>.Success(summary);
    }
}
