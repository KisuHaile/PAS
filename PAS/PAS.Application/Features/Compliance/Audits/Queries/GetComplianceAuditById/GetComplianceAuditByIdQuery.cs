using Application.Common.Security;
using Application.Features.Compliance.Audits.Dtos;
using MediatR;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAuditById;

[Authorize(Permissions = Permissions.ComplianceAudits.View)]
public record GetComplianceAuditByIdQuery(Guid Id) : IRequest<Result<ComplianceAuditDetailDto>>;
