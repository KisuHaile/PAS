using Application.Features.Common.DocumentAttachments.Dtos;
using MediatR;

namespace Application.Features.Common.DocumentAttachments.Queries.GetDocumentsSummary;

public class GetDocumentsSummaryHandler : IRequestHandler<GetDocumentsSummaryQuery, Result<DocumentSummaryDto>>
{
    private readonly IApplicationDbContext _context;

    public GetDocumentsSummaryHandler(IApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<Result<DocumentSummaryDto>> Handle(GetDocumentsSummaryQuery request, CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        var soonCutoff = now.AddDays(DocumentAttachmentHelper.ExpiringSoonThresholdDays);

        var docs = await _context.DocumentAttachments
            .Where(d => !d.IsDeleted)
            .Select(d => new { d.Status, d.ExpiryDate })
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        var summary = new DocumentSummaryDto
        {
            TotalDocuments = docs.Count,
            PendingReviewCount = docs.Count(d => string.Equals(d.Status, "Pending Review", StringComparison.OrdinalIgnoreCase)),
            VerifiedCount = docs.Count(d => string.Equals(d.Status, "Verified", StringComparison.OrdinalIgnoreCase)),
            ArchivedCount = docs.Count(d => string.Equals(d.Status, "Archived", StringComparison.OrdinalIgnoreCase)),
            ExpiredCount = docs.Count(d => !string.Equals(d.Status, "Archived", StringComparison.OrdinalIgnoreCase)
                                           && d.ExpiryDate.HasValue
                                           && d.ExpiryDate.Value < now),
            ExpiringSoonCount = docs.Count(d => !string.Equals(d.Status, "Archived", StringComparison.OrdinalIgnoreCase)
                                                && d.ExpiryDate.HasValue
                                                && d.ExpiryDate.Value >= now
                                                && d.ExpiryDate.Value <= soonCutoff)
        };

        return Result<DocumentSummaryDto>.Success(summary);
    }
}
