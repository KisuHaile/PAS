using Application.Features.Common.DocumentAttachments.Dtos;
using AutoMapper;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;

namespace Application.Features.Common.DocumentAttachments.Queries.GetDocuments;

public class GetDocumentsHandler : IRequestHandler<GetDocumentsQuery, Result<PaginatedList<DocumentAttachmentDto>>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;
    private readonly UserManager<ApplicationUser> _userManager;

    public GetDocumentsHandler(
        IApplicationDbContext context,
        IMapper mapper,
        UserManager<ApplicationUser> userManager)
    {
        _context = context;
        _mapper = mapper;
        _userManager = userManager;
    }

    public async Task<Result<PaginatedList<DocumentAttachmentDto>>> Handle(GetDocumentsQuery request, CancellationToken cancellationToken)
    {
        var query = _context.DocumentAttachments
            .Where(d => !d.IsDeleted)
            .AsNoTracking();

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            var search = request.SearchTerm.Trim();
            query = query.Where(d =>
                d.Title.Contains(search) ||
                d.FileName.Contains(search) ||
                d.Category.Contains(search) ||
                d.RelatedEntityName.Contains(search) ||
                (d.RelatedEntityReference != null && d.RelatedEntityReference.Contains(search)) ||
                (d.Description != null && d.Description.Contains(search)));
        }

        if (!string.IsNullOrWhiteSpace(request.Category) && !request.Category.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            var category = request.Category.Trim();
            query = query.Where(d => d.Category == category);
        }

        if (!string.IsNullOrWhiteSpace(request.EntityName) && !request.EntityName.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            var entityName = request.EntityName.Trim();
            query = query.Where(d => d.RelatedEntityName == entityName);
        }

        if (!string.IsNullOrWhiteSpace(request.Classification) && !request.Classification.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            var classification = request.Classification.Trim();
            query = query.Where(d => d.Classification == classification);
        }

        if (!string.IsNullOrWhiteSpace(request.Status) && !request.Status.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            var status = request.Status.Trim();
            var now = DateTime.UtcNow;
            var soonCutoff = now.AddDays(DocumentAttachmentHelper.ExpiringSoonThresholdDays);

            if (status.Equals("Expiring Soon", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(d =>
                    d.Status != "Archived" &&
                    d.ExpiryDate.HasValue &&
                    d.ExpiryDate.Value >= now &&
                    d.ExpiryDate.Value <= soonCutoff);
            }
            else if (status.Equals("Expired", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(d =>
                    d.Status != "Archived" &&
                    d.ExpiryDate.HasValue &&
                    d.ExpiryDate.Value < now);
            }
            else
            {
                query = query.Where(d => d.Status == status);
            }
        }

        var pageNumber = request.PageNumber < 1 ? 1 : request.PageNumber;
        var pageSize = request.PageSize < 1 ? 12 : Math.Min(request.PageSize, 100);

        var paginated = await query
            .OrderByDescending(d => d.CreatedAt)
            .ProjectTo<DocumentAttachmentDto>(_mapper.ConfigurationProvider)
            .PaginatedListAsync(pageNumber, pageSize);

        await DocumentAttachmentHelper.EnrichDtosAsync(paginated.Items, _userManager, cancellationToken);

        return Result<PaginatedList<DocumentAttachmentDto>>.Success(paginated);
    }
}
