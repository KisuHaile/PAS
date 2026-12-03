using Application.Common.Security;
using MediatR;

namespace Application.Features.Compliance.Audits.Commands.UpdateComplianceAudit;

[Authorize(Permissions = Permissions.ComplianceAudits.Edit)]
public record UpdateComplianceAuditCommand : IRequest<Result>
{
    public Guid Id { get; init; }
    public string Title { get; init; } = string.Empty;
    public string Scope { get; init; } = string.Empty;
    public string LeadAuditorName { get; init; } = string.Empty;
    public DateTime PlannedStartDate { get; init; }
    public DateTime DueDate { get; init; }
    public string? Findings { get; init; }
}
