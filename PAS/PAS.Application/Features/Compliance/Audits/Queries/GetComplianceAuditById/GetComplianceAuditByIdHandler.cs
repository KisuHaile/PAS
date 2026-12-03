using Application.Features.Common.DocumentAttachments;
using Application.Features.Common.DocumentAttachments.Dtos;
using Application.Features.Compliance.Audits.Dtos;
using AutoMapper;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAuditById;

public class GetComplianceAuditByIdHandler : IRequestHandler<GetComplianceAuditByIdQuery, Result<ComplianceAuditDetailDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;
    private readonly UserManager<ApplicationUser> _userManager;

    public GetComplianceAuditByIdHandler(
        IApplicationDbContext context,
        IMapper mapper,
        UserManager<ApplicationUser> userManager)
    {
        _context = context;
        _mapper = mapper;
        _userManager = userManager;
    }

    public async Task<Result<ComplianceAuditDetailDto>> Handle(GetComplianceAuditByIdQuery request, CancellationToken cancellationToken)
    {
        var entity = await _context.ComplianceAudits
            .AsNoTracking()
            .FirstOrDefaultAsync(a => a.Id == request.Id && !a.IsDeleted, cancellationToken);

        if (entity == null)
        {
            throw new NotFoundException(nameof(ComplianceAudit), request.Id);
        }

        var dto = _mapper.Map<ComplianceAuditDetailDto>(entity);

        var auditTrails = await _context.AuditTrails
            .Where(a => a.EntityName == nameof(ComplianceAudit) && a.EntityId == entity.Id && !a.IsDeleted)
            .OrderByDescending(a => a.ActionDate)
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        var userGuids = new List<Guid> { entity.CreatedById };
        userGuids.AddRange(auditTrails.Select(a => a.UserId));

        var userMap = await ComplianceAuditHelper.ResolveUserNamesAsync(userGuids, _userManager, cancellationToken);
        ComplianceAuditHelper.ApplyEnrichment(dto, userMap);

        dto.AuditHistory = auditTrails.Select(a => new ComplianceAuditHistoryDto
        {
            Date = a.ActionDate,
            Action = a.Action,
            PerformedBy = a.UserId == Guid.Empty
                ? "System"
                : (userMap.TryGetValue(a.UserId.ToString(), out var name) ? name : "Unknown")
        }).ToList();

        var linkedDocuments = await _context.DocumentAttachments
            .Where(d => !d.IsDeleted &&
                        d.RelatedEntityName == nameof(ComplianceAudit) &&
                        (d.RelatedEntityId == entity.Id || d.RelatedEntityReference == entity.Reference))
            .OrderByDescending(d => d.CreatedAt)
            .ProjectTo<DocumentAttachmentDto>(_mapper.ConfigurationProvider)
            .ToListAsync(cancellationToken);

        await DocumentAttachmentHelper.EnrichDtosAsync(linkedDocuments, _userManager, cancellationToken);
        dto.LinkedDocuments = linkedDocuments;

        return Result<ComplianceAuditDetailDto>.Success(dto);
    }
}
