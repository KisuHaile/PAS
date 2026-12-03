using Application.Common.Security;
using Application.Features.Common.DocumentAttachments.Dtos;
using MediatR;

namespace Application.Features.Common.DocumentAttachments.Queries.GetDocumentsSummary;

[Authorize(Permissions = Permissions.Documents.View)]
public record GetDocumentsSummaryQuery : IRequest<Result<DocumentSummaryDto>>;
