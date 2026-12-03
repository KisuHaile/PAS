using Application.Common.Security;
using MediatR;

namespace Application.Features.Common.DocumentAttachments.Commands.UpdateDocumentStatus;

[Authorize(Permissions = $"{Permissions.Documents.Verify},{Permissions.Documents.Archive}")]
public record UpdateDocumentStatusCommand : IRequest<Result>
{
    public Guid Id { get; init; }
    public string Status { get; init; } = string.Empty;
    public string? Remarks { get; init; }
}
