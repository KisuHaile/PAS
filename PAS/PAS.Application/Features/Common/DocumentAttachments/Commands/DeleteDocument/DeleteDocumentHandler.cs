using Application.Events;
using MediatR;

namespace Application.Features.Common.DocumentAttachments.Commands.DeleteDocument;

public class DeleteDocumentCommandHandler : IRequestHandler<DeleteDocumentCommand, Result>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;
    private readonly IMediator _mediator;

    public DeleteDocumentCommandHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser,
        IMediator mediator)
    {
        _context = context;
        _currentUser = currentUser;
        _mediator = mediator;
    }

    public async Task<Result> Handle(DeleteDocumentCommand request, CancellationToken cancellationToken)
    {
        var attachment = await _context.DocumentAttachments
            .FirstOrDefaultAsync(a => a.Id == request.Id && !a.IsDeleted, cancellationToken);

        if (attachment == null)
        {
            throw new NotFoundException(nameof(DocumentAttachment), request.Id);
        }

        // Soft delete metadata only; preserve physical file for compliance audit integrity
        attachment.SoftDelete();

        var auditTrail = new Domain.Common.AuditTrail(
            _currentUser.UserGuid ?? Guid.Empty,
            "DELETE_DOCUMENT",
            nameof(DocumentAttachment),
            attachment.Id);
        _context.AuditTrails.Add(auditTrail);

        await _context.SaveChangesAsync(cancellationToken);

        await _mediator.Publish(new EntityDeletedEvent<DocumentAttachment>(attachment, _currentUser.UserGuid), cancellationToken);

        return Result.Success();
    }
}
