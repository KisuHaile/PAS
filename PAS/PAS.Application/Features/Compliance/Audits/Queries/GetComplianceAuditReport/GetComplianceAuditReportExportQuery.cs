using Application.Common.Security;
using Application.Features.Compliance.Audits.Dtos;
using MediatR;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAuditReport;

[Authorize(Permissions = Permissions.ComplianceAudits.View)]
public record GetComplianceAuditReportExportQuery : IRequest<Result<ComplianceAuditReportExportDto>>
{
    public string Period { get; init; } = "this_month";
    public string? FromDate { get; init; }
    public string? ToDate { get; init; }
}
