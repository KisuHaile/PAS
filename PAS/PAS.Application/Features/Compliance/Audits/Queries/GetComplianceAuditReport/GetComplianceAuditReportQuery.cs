using Application.Common.Security;
using Application.Features.Compliance.Audits.Dtos;
using MediatR;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAuditReport;

[Authorize(Permissions = Permissions.ComplianceAudits.View)]
public record GetComplianceAuditReportQuery : IRequest<Result<ComplianceAuditReportDto>>
{
    public string Period { get; init; } = "this_month";
    public string? FromDate { get; init; }
    public string? ToDate { get; init; }
    public int PageNumber { get; init; } = 1;
    public int PageSize { get; init; } = 10;
}
