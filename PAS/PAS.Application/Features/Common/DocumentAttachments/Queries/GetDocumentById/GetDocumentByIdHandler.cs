using Application.Features.Common.DocumentAttachments.Dtos;
using AutoMapper;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;

namespace Application.Features.Common.DocumentAttachments.Queries.GetDocumentById;

public class GetDocumentByIdHandler : IRequestHandler<GetDocumentByIdQuery, Result<DocumentAttachmentDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly ICurrentUserService _currentUser;

    public GetDocumentByIdHandler(
        IApplicationDbContext context,
        IMapper mapper,
        UserManager<ApplicationUser> userManager,
        ICurrentUserService currentUser)
    {
        _context = context;
        _mapper = mapper;
        _userManager = userManager;
        _currentUser = currentUser;
    }

    public async Task<Result<DocumentAttachmentDto>> Handle(GetDocumentByIdQuery request, CancellationToken cancellationToken)
    {
        var document = await _context.DocumentAttachments
            .AsNoTracking()
            .FirstOrDefaultAsync(d => d.Id == request.Id && !d.IsDeleted, cancellationToken);

        if (document == null)
        {
            throw new NotFoundException(nameof(DocumentAttachment), request.Id);
        }

        var documentDto = _mapper.Map<DocumentAttachmentDto>(document);
        await DocumentAttachmentHelper.EnrichDtosAsync(new[] { documentDto }, _userManager, cancellationToken);

        var auditTrail = new Domain.Common.AuditTrail(
            _currentUser.UserGuid ?? Guid.Empty,
            "VIEW_DOCUMENT",
            nameof(DocumentAttachment),
            document.Id);
        _context.AuditTrails.Add(auditTrail);
        await _context.SaveChangesAsync(cancellationToken);

        return Result<DocumentAttachmentDto>.Success(documentDto);
    }
}
