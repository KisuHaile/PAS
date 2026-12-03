using Application.Events;
using MediatR;

namespace Application.Features.Common.DocumentAttachments.Commands.UpdateDocumentStatus;

public class UpdateDocumentStatusCommandHandler : IRequestHandler<UpdateDocumentStatusCommand, Result>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;
    private readonly IMediator _mediator;

    public UpdateDocumentStatusCommandHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser,
        IMediator mediator)
    {
        _context = context;
        _currentUser = currentUser;
        _mediator = mediator;
    }

    public async Task<Result> Handle(UpdateDocumentStatusCommand request, CancellationToken cancellationToken)
    {
        var attachment = await _context.DocumentAttachments
            .FirstOrDefaultAsync(d => d.Id == request.Id && !d.IsDeleted, cancellationToken);

        if (attachment == null)
        {
            throw new NotFoundException(nameof(DocumentAttachment), request.Id);
        }

        var normalizedStatus = NormalizeStatus(request.Status);
        var isAdmin = _currentUser.IsInRole("Admin") || _currentUser.IsInRole("Super Admin");

        if (!isAdmin)
        {
            if (normalizedStatus == "Verified" && !_currentUser.HasPermission(Permissions.Documents.Verify))
            {
                throw new ForbiddenAccessException("User does not have permission to verify documents.");
            }
            if (normalizedStatus == "Archived" && !_currentUser.HasPermission(Permissions.Documents.Archive))
            {
                throw new ForbiddenAccessException("User does not have permission to archive documents.");
            }
        }

        var userId = _currentUser.UserGuid ?? Guid.Empty;
        attachment.UpdateStatus(normalizedStatus, userId, request.Remarks);

        var auditAction = normalizedStatus switch
        {
            "Verified" => "VERIFY_DOCUMENT",
            "Archived" => "ARCHIVE_DOCUMENT",
            _ => "UPDATE_DOCUMENT_STATUS"
        };

        var auditTrail = new Domain.Common.AuditTrail(
            userId,
            auditAction,
            nameof(DocumentAttachment),
            attachment.Id);
        _context.AuditTrails.Add(auditTrail);

        await _context.SaveChangesAsync(cancellationToken);

        await _mediator.Publish(new EntityUpdatedEvent<DocumentAttachment>(attachment, _currentUser.UserGuid), cancellationToken);

        return Result.Success();
    }

    private static string NormalizeStatus(string status)
    {
        var trimmed = status.Trim();
        if (trimmed.Equals("Verified", StringComparison.OrdinalIgnoreCase)) return "Verified";
        if (trimmed.Equals("Archived", StringComparison.OrdinalIgnoreCase)) return "Archived";
        return "Pending Review";
    }
}
