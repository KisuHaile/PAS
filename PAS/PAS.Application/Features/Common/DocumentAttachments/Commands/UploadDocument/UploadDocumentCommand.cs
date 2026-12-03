using Application.Common.Security;
using MediatR;
using Microsoft.AspNetCore.Http;

namespace Application.Features.Common.DocumentAttachments.Commands.UploadDocument;

[Authorize(Permissions = Permissions.Documents.Upload)]
public record UploadDocumentCommand : IRequest<Result<Guid>>
{
    public IFormFile File { get; init; } = null!;
    public Guid? RelatedEntityId { get; init; }
    public string RelatedEntityName { get; init; } = "General";
    public string? RelatedEntityReference { get; init; }
    public string? Title { get; init; }
    public string? Category { get; init; }
    public string? Description { get; init; }
    public string? Classification { get; init; }
    public DateTime? ExpiryDate { get; init; }
}
