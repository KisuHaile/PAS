using Application.Common.Security;
using Application.Features.Compliance.Audits.Dtos;
using MediatR;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAudits;

[Authorize(Permissions = Permissions.ComplianceAudits.View)]
public record GetComplianceAuditsQuery : IRequest<Result<PaginatedList<ComplianceAuditDto>>>
{
    public string? Status { get; init; }
    public string? SearchTerm { get; init; }
    public int PageNumber { get; init; } = 1;
    public int PageSize { get; init; } = 10;
}
