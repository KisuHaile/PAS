using Application.Common.Security;
using Application.Features.Compliance.Audits.Dtos;
using MediatR;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAuditSummary;

[Authorize(Permissions = Permissions.ComplianceAudits.View)]
public record GetComplianceAuditSummaryQuery : IRequest<Result<ComplianceAuditSummaryDto>>;
