using Application.Common.Security;
using MediatR;

namespace Application.Features.Compliance.Audits.Commands.CreateComplianceAudit;

[Authorize(Permissions = Permissions.ComplianceAudits.Create)]
public record CreateComplianceAuditCommand : IRequest<Result<Guid>>
{
    public string Title { get; init; } = string.Empty;
    public string Scope { get; init; } = string.Empty;
    public string? LeadAuditorName { get; init; }
    public DateTime PlannedStartDate { get; init; }
    public DateTime DueDate { get; init; }
    public string? Findings { get; init; }
}
