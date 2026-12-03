using Application.Common.Security;
using MediatR;

namespace Application.Features.Compliance.Audits.Commands.UpdateComplianceAuditStatus;

[Authorize(Permissions = $"{Permissions.ComplianceAudits.Edit},{Permissions.ComplianceAudits.Complete}")]
public record UpdateComplianceAuditStatusCommand : IRequest<Result>
{
    public Guid Id { get; init; }
    public string Status { get; init; } = string.Empty;
    public string? Findings { get; init; }
}
