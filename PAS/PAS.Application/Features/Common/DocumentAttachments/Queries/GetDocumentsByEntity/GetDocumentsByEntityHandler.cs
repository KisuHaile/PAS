using Application.Features.Common.DocumentAttachments.Dtos;
using AutoMapper;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;

namespace Application.Features.Common.DocumentAttachments.Queries.GetDocumentsByEntity;

public class GetDocumentsByEntityHandler : IRequestHandler<GetDocumentsByEntityQuery, Result<List<DocumentAttachmentDto>>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;
    private readonly UserManager<ApplicationUser> _userManager;

    public GetDocumentsByEntityHandler(
        IApplicationDbContext context,
        IMapper mapper,
        UserManager<ApplicationUser> userManager)
    {
        _context = context;
        _mapper = mapper;
        _userManager = userManager;
    }

    public async Task<Result<List<DocumentAttachmentDto>>> Handle(GetDocumentsByEntityQuery request, CancellationToken cancellationToken)
    {
        var documents = await _context.DocumentAttachments
            .Where(d => d.RelatedEntityName == request.EntityName &&
                       d.RelatedEntityId == request.EntityId &&
                       !d.IsDeleted)
            .OrderByDescending(d => d.CreatedAt)
            .ProjectTo<DocumentAttachmentDto>(_mapper.ConfigurationProvider)
            .ToListAsync(cancellationToken);

        await DocumentAttachmentHelper.EnrichDtosAsync(documents, _userManager, cancellationToken);

        return Result<List<DocumentAttachmentDto>>.Success(documents);
    }
}
