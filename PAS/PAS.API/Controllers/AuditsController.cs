using Application.Features.Compliance.Audits.Commands.CreateComplianceAudit;
using Application.Features.Compliance.Audits.Commands.UpdateComplianceAudit;
using Application.Features.Compliance.Audits.Commands.UpdateComplianceAuditStatus;
using Application.Features.Compliance.Audits.Dtos;
using Application.Features.Compliance.Audits.Queries.GetComplianceAuditById;
using Application.Features.Compliance.Audits.Queries.GetComplianceAuditReport;
using Application.Features.Compliance.Audits.Queries.GetComplianceAudits;
using Application.Features.Compliance.Audits.Queries.GetComplianceAuditSummary;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PAS.API.Models.Responses;
using Swashbuckle.AspNetCore.Annotations;

namespace PAS.API.Controllers;

[Authorize]
public class AuditsController : BaseApiController
{
    private readonly ILogger<AuditsController> _logger;

    public AuditsController(ILogger<AuditsController> logger)
    {
        _logger = logger;
    }

    /// <summary>
    /// Get compliance audits (paginated)
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Get compliance audits (paginated)")]
    [ProducesResponseType(typeof(ApiResponse<PaginatedResponse<ComplianceAuditDto>>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<ApiResponse<PaginatedResponse<ComplianceAuditDto>>>> GetAudits(
        [FromQuery] string? status = null,
        [FromQuery] string? searchTerm = null,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 10)
    {
        var query = new GetComplianceAuditsQuery
        {
            Status = status,
            SearchTerm = searchTerm,
            PageNumber = pageNumber,
            PageSize = pageSize
        };

        var result = await Mediator.Send(query);

        if (result.Succeeded && result.Data != null)
        {
            var paginatedResponse = new PaginatedResponse<ComplianceAuditDto>
            {
                Items = result.Data.Items,
                PageNumber = result.Data.PageNumber,
                TotalPages = result.Data.TotalPages,
                TotalCount = result.Data.TotalCount,
                HasPreviousPage = result.Data.HasPreviousPage,
                HasNextPage = result.Data.HasNextPage
            };
            return Ok(ApiResponse<PaginatedResponse<ComplianceAuditDto>>.SuccessResponse(paginatedResponse));
        }

        return HandleResult(result);
    }

    /// <summary>
    /// Get compliance audits summary metrics
    /// </summary>
    [HttpGet("summary")]
    [SwaggerOperation(Summary = "Get compliance audits summary")]
    [ProducesResponseType(typeof(ApiResponse<ComplianceAuditSummaryDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<ApiResponse<ComplianceAuditSummaryDto>>> GetAuditsSummary()
    {
        var result = await Mediator.Send(new GetComplianceAuditSummaryQuery());
        return HandleResult(result);
    }

    /// <summary>
    /// Get period-scoped compliance audit report summary, charts, and paginated findings
    /// </summary>
    [HttpGet("report")]
    [SwaggerOperation(Summary = "Get compliance audit report for a chosen EAT period")]
    [ProducesResponseType(typeof(ApiResponse<ComplianceAuditReportDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<ApiResponse<ComplianceAuditReportDto>>> GetAuditReport(
        [FromQuery] string period = "this_month",
        [FromQuery] string? fromDate = null,
        [FromQuery] string? toDate = null,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 10)
    {
        var query = new GetComplianceAuditReportQuery
        {
            Period = period,
            FromDate = fromDate,
            ToDate = toDate,
            PageNumber = pageNumber,
            PageSize = pageSize
        };

        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Get all matching compliance audits and findings for export in the chosen EAT period
    /// </summary>
    [HttpGet("report/export")]
    [SwaggerOperation(Summary = "Get full compliance audit report dataset for export")]
    [ProducesResponseType(typeof(ApiResponse<ComplianceAuditReportExportDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<ApiResponse<ComplianceAuditReportExportDto>>> GetAuditReportExport(
        [FromQuery] string period = "this_month",
        [FromQuery] string? fromDate = null,
        [FromQuery] string? toDate = null)
    {
        var query = new GetComplianceAuditReportExportQuery
        {
            Period = period,
            FromDate = fromDate,
            ToDate = toDate
        };

        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Get compliance audit by ID
    /// </summary>
    [HttpGet("{id}")]
    [SwaggerOperation(Summary = "Get compliance audit by ID")]
    [ProducesResponseType(typeof(ApiResponse<ComplianceAuditDetailDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ApiResponse<ComplianceAuditDetailDto>>> GetAuditById(Guid id)
    {
        var result = await Mediator.Send(new GetComplianceAuditByIdQuery(id));
        return HandleResult(result);
    }

    /// <summary>
    /// Create a new compliance audit
    /// </summary>
    [HttpPost]
    [SwaggerOperation(Summary = "Create a new compliance audit")]
    [ProducesResponseType(typeof(ApiResponse<Guid>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<ApiResponse<Guid>>> CreateAudit(CreateComplianceAuditCommand command)
    {
        _logger.LogInformation("Creating compliance audit: {Title}", command.Title);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Update compliance audit details (allowed while not Completed)
    /// </summary>
    [HttpPut("{id}")]
    [SwaggerOperation(Summary = "Update compliance audit details")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateAudit(Guid id, UpdateComplianceAuditRequest request)
    {
        var command = new UpdateComplianceAuditCommand
        {
            Id = id,
            Title = request.Title,
            Scope = request.Scope,
            LeadAuditorName = request.LeadAuditorName,
            PlannedStartDate = request.PlannedStartDate,
            DueDate = request.DueDate,
            Findings = request.Findings
        };

        _logger.LogInformation("Updating compliance audit: {Id}", id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Advance compliance audit status (Planned -> In Progress -> Completed)
    /// </summary>
    [HttpPatch("{id}/status")]
    [SwaggerOperation(Summary = "Update compliance audit status")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateAuditStatus(Guid id, UpdateComplianceAuditStatusRequest request)
    {
        var command = new UpdateComplianceAuditStatusCommand
        {
            Id = id,
            Status = request.Status,
            Findings = request.Findings
        };

        _logger.LogInformation("Updating compliance audit status: {Id} -> {Status}", id, request.Status);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }
}

public record UpdateComplianceAuditRequest(
    string Title,
    string Scope,
    string LeadAuditorName,
    DateTime PlannedStartDate,
    DateTime DueDate,
    string? Findings = null);

public record UpdateComplianceAuditStatusRequest(
    string Status,
    string? Findings = null);
