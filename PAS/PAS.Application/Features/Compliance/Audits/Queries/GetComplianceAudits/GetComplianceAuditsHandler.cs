using Application.Features.Compliance.Audits.Dtos;
using AutoMapper;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAudits;

public class GetComplianceAuditsHandler : IRequestHandler<GetComplianceAuditsQuery, Result<PaginatedList<ComplianceAuditDto>>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;
    private readonly UserManager<ApplicationUser> _userManager;

    public GetComplianceAuditsHandler(
        IApplicationDbContext context,
        IMapper mapper,
        UserManager<ApplicationUser> userManager)
    {
        _context = context;
        _mapper = mapper;
        _userManager = userManager;
    }

    public async Task<Result<PaginatedList<ComplianceAuditDto>>> Handle(GetComplianceAuditsQuery request, CancellationToken cancellationToken)
    {
        var query = _context.ComplianceAudits
            .Where(a => !a.IsDeleted)
            .AsNoTracking();

        if (!string.IsNullOrWhiteSpace(request.Status) && !request.Status.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            var statusFilter = request.Status.Trim();
            if (statusFilter.Equals("Pending", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(a =>
                    a.Status == ComplianceAudit.StatusPlanned ||
                    a.Status == ComplianceAudit.StatusInProgress);
            }
            else if (statusFilter.Equals(ComplianceAudit.StatusPlanned, StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(a => a.Status == ComplianceAudit.StatusPlanned);
            }
            else if (statusFilter.Equals(ComplianceAudit.StatusInProgress, StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(a => a.Status == ComplianceAudit.StatusInProgress);
            }
            else if (statusFilter.Equals(ComplianceAudit.StatusCompleted, StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(a => a.Status == ComplianceAudit.StatusCompleted);
            }
            else
            {
                query = query.Where(a => a.Status == statusFilter);
            }
        }

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            var search = request.SearchTerm.Trim();
            query = query.Where(a =>
                a.Reference.Contains(search) ||
                a.Title.Contains(search) ||
                a.Scope.Contains(search) ||
                a.LeadAuditorName.Contains(search));
        }

        var pageNumber = request.PageNumber < 1 ? 1 : request.PageNumber;
        var pageSize = request.PageSize < 1 ? 10 : Math.Min(request.PageSize, 100);

        var paginated = await query
            .OrderByDescending(a => a.CreatedAt)
            .ProjectTo<ComplianceAuditDto>(_mapper.ConfigurationProvider)
            .PaginatedListAsync(pageNumber, pageSize);

        var userMap = await ComplianceAuditHelper.ResolveUserNamesAsync(
            paginated.Items.Select(i => i.CreatedById),
            _userManager,
            cancellationToken);

        foreach (var item in paginated.Items)
        {
            ComplianceAuditHelper.ApplyEnrichment(item, userMap);
        }

        return Result<PaginatedList<ComplianceAuditDto>>.Success(paginated);
    }
}
