using Application.Common.Security;
using Application.Features.Receiving.Inspections.Dtos;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace Application.Features.Receiving.Inspections.Queries.GetInspectionsSummary;

[Authorize(Permissions = $"{Permissions.Receiving.View},{Application.Constants.Permissions.Receiving.ViewInspections}")]
public record GetInspectionsSummaryQuery : IRequest<Result<InspectionSummaryDto>>
{
    public Guid? ReceivingNoteId { get; init; }
    public bool? IsPassed { get; init; }
    public Guid? InspectorId { get; init; }
    public DateTime? FromDate { get; init; }
    public DateTime? ToDate { get; init; }
    public string? SearchTerm { get; init; }
}

public class GetInspectionsSummaryHandler : IRequestHandler<GetInspectionsSummaryQuery, Result<InspectionSummaryDto>>
{
    private readonly IApplicationDbContext _context;

    public GetInspectionsSummaryHandler(IApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<Result<InspectionSummaryDto>> Handle(
        GetInspectionsSummaryQuery request,
        CancellationToken cancellationToken)
    {
        var query = _context.InspectionLogs
            .Where(i => !i.IsDeleted)
            .AsNoTracking();

        query = InspectionQueryFilterHelper.ApplyFilters(
            query,
            request.ReceivingNoteId,
            request.IsPassed,
            request.InspectorId,
            request.FromDate,
            request.ToDate,
            request.SearchTerm);

        var totalCount = await query.CountAsync(cancellationToken);
        var passedCount = await query.CountAsync(i => i.IsPassed, cancellationToken);
        var failedCount = totalCount - passedCount;

        return Result<InspectionSummaryDto>.Success(new InspectionSummaryDto
        {
            TotalCount = totalCount,
            PassedCount = passedCount,
            FailedCount = failedCount
        });
    }
}
