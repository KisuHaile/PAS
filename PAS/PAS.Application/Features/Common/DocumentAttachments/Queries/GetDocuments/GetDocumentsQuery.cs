using Application.Common.Security;
using Application.Features.Common.DocumentAttachments.Dtos;
using MediatR;

namespace Application.Features.Common.DocumentAttachments.Queries.GetDocuments;

[Authorize(Permissions = Permissions.Documents.View)]
public record GetDocumentsQuery : IRequest<Result<PaginatedList<DocumentAttachmentDto>>>
{
    public string? SearchTerm { get; init; }
    public string? Category { get; init; }
    public string? EntityName { get; init; }
    public string? Status { get; init; }
    public string? Classification { get; init; }
    public int PageNumber { get; init; } = 1;
    public int PageSize { get; init; } = 12;
}
