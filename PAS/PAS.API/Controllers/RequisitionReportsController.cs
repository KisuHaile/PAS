using Application.Features.Reports.RequisitionHistoryReport;
using Application.Features.Reports.RequisitionHistoryReport.Dtos;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PAS.API.Models.Responses;
using Swashbuckle.AspNetCore.Annotations;

namespace PAS.API.Controllers;

[Authorize]
public class RequisitionReportsController : BaseApiController
{
    private readonly ILogger<RequisitionReportsController> _logger;

    public RequisitionReportsController(ILogger<RequisitionReportsController> logger)
    {
        _logger = logger;
    }

    /// <summary>
    /// Generate requisition history report
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Generate requisition history report")]
    [ProducesResponseType(typeof(ApiResponse<RequisitionHistoryReportDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<RequisitionHistoryReportDto>>> GetRequisitionHistoryReport(
        [FromQuery] DateTime? fromDate = null,
        [FromQuery] DateTime? toDate = null,
        [FromQuery] string? status = null,
        [FromQuery] Guid? requesterId = null)
    {
        var query = new RequisitionHistoryReportQuery
        {
            FromDate = fromDate ?? DateTime.UtcNow.AddMonths(-1),
            ToDate = toDate ?? DateTime.UtcNow,
            Status = status,
            RequesterId = requesterId
        };

        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Export requisition history report to CSV
    /// </summary>
    [HttpGet("export")]
    [SwaggerOperation(Summary = "Export requisition history report to CSV")]
    [ProducesResponseType(typeof(FileResult), StatusCodes.Status200OK)]
    public async Task<IActionResult> ExportRequisitionHistoryReport(
        [FromQuery] DateTime? fromDate = null,
        [FromQuery] DateTime? toDate = null,
        [FromQuery] string? status = null,
        [FromQuery] Guid? requesterId = null)
    {
        var query = new RequisitionHistoryReportQuery
        {
            FromDate = fromDate ?? DateTime.UtcNow.AddMonths(-1),
            ToDate = toDate ?? DateTime.UtcNow,
            Status = status,
            RequesterId = requesterId
        };

        var result = await Mediator.Send(query);

        if (result.Succeeded && result.Data != null)
        {
            var csvBytes = GenerateCsvReport(result.Data);
            return File(csvBytes, "text/csv; charset=utf-8",
                $"Requisition_History_{DateTime.Now:yyyyMMdd}.csv");
        }

        return HandleResult(result);
    }

    private byte[] GenerateCsvReport(RequisitionHistoryReportDto data)
    {
        var sb = new System.Text.StringBuilder();
        sb.AppendLine("SR Number,Request Date,Requester,Department,Status,Item Count,Total Quantity,Issued Quantity,Approver,Approved Date");
        if (data.Requisitions != null)
        {
            foreach (var req in data.Requisitions)
            {
                sb.AppendLine($"\"{req.SRNumber}\",\"{req.RequestDate:yyyy-MM-dd}\",\"{req.RequesterName}\",\"{req.Department}\",\"{req.Status}\",{req.ItemCount},{req.TotalQuantity},{req.IssuedQuantity},\"{req.ApproverName ?? string.Empty}\",\"{(req.ApprovedDate.HasValue ? req.ApprovedDate.Value.ToString("yyyy-MM-dd") : string.Empty)}\"");
            }
        }
        return System.Text.Encoding.UTF8.GetBytes(sb.ToString());
    }
}