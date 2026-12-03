using Application.Features.Common.DocumentAttachments.Commands.DeleteDocument;
using Application.Features.Common.DocumentAttachments.Commands.DownloadDocument;
using Application.Features.Common.DocumentAttachments.Commands.UpdateDocumentStatus;
using Application.Features.Common.DocumentAttachments.Commands.UploadDocument;
using Application.Features.Common.DocumentAttachments.Dtos;
using Application.Features.Common.DocumentAttachments.Queries.GetDocumentById;
using Application.Features.Common.DocumentAttachments.Queries.GetDocuments;
using Application.Features.Common.DocumentAttachments.Queries.GetDocumentsByEntity;
using Application.Features.Common.DocumentAttachments.Queries.GetDocumentsSummary;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PAS.API.Models.Responses;
using Swashbuckle.AspNetCore.Annotations;

namespace PAS.API.Controllers;

[Authorize]
public class DocumentsController : BaseApiController
{
    private readonly ILogger<DocumentsController> _logger;

    public DocumentsController(ILogger<DocumentsController> logger)
    {
        _logger = logger;
    }

    /// <summary>
    /// Get all documents with pagination and filters
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Get all documents (paginated)")]
    [ProducesResponseType(typeof(ApiResponse<PaginatedResponse<DocumentAttachmentDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<PaginatedResponse<DocumentAttachmentDto>>>> GetDocuments(
        [FromQuery] string? searchTerm = null,
        [FromQuery] string? category = null,
        [FromQuery] string? entityName = null,
        [FromQuery] string? status = null,
        [FromQuery] string? classification = null,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 12)
    {
        var query = new GetDocumentsQuery
        {
            SearchTerm = searchTerm,
            Category = category,
            EntityName = entityName,
            Status = status,
            Classification = classification,
            PageNumber = pageNumber,
            PageSize = pageSize
        };

        var result = await Mediator.Send(query);

        if (result.Succeeded && result.Data != null)
        {
            var paginatedResponse = new PaginatedResponse<DocumentAttachmentDto>
            {
                Items = result.Data.Items,
                PageNumber = result.Data.PageNumber,
                TotalPages = result.Data.TotalPages,
                TotalCount = result.Data.TotalCount,
                HasPreviousPage = result.Data.HasPreviousPage,
                HasNextPage = result.Data.HasNextPage
            };
            return Ok(ApiResponse<PaginatedResponse<DocumentAttachmentDto>>.SuccessResponse(paginatedResponse));
        }

        return HandleResult(result);
    }

    /// <summary>
    /// Get compliance documents summary metrics
    /// </summary>
    [HttpGet("summary")]
    [SwaggerOperation(Summary = "Get compliance documents summary")]
    [ProducesResponseType(typeof(ApiResponse<DocumentSummaryDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<DocumentSummaryDto>>> GetDocumentsSummary()
    {
        var result = await Mediator.Send(new GetDocumentsSummaryQuery());
        return HandleResult(result);
    }

    /// <summary>
    /// Get documents by entity
    /// </summary>
    [HttpGet("by-entity")]
    [SwaggerOperation(Summary = "Get documents by entity")]
    [ProducesResponseType(typeof(ApiResponse<List<DocumentAttachmentDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<List<DocumentAttachmentDto>>>> GetDocumentsByEntity(
        [FromQuery] string entityName,
        [FromQuery] Guid entityId)
    {
        var query = new GetDocumentsByEntityQuery
        {
            EntityName = entityName,
            EntityId = entityId
        };

        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Get document by ID
    /// </summary>
    [HttpGet("{id}")]
    [SwaggerOperation(Summary = "Get document by ID")]
    [ProducesResponseType(typeof(ApiResponse<DocumentAttachmentDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ApiResponse<DocumentAttachmentDto>>> GetDocumentById(Guid id)
    {
        var query = new GetDocumentByIdQuery(id);
        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Upload a document
    /// </summary>
    [HttpPost("upload")]
    [Consumes("multipart/form-data")]
    [RequestFormLimits(MultipartBodyLengthLimit = 10 * 1024 * 1024)]
    [SwaggerOperation(Summary = "Upload a document")]
    [ProducesResponseType(typeof(ApiResponse<Guid>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ApiResponse<Guid>>> UploadDocument([FromForm] UploadDocumentCommand command)
    {
        _logger.LogInformation("Uploading document: {FileName}", command.File?.FileName);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Download or inline-preview a document
    /// </summary>
    [HttpGet("{id}/download")]
    [SwaggerOperation(Summary = "Download or preview a document")]
    [ProducesResponseType(typeof(FileResult), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DownloadDocument(Guid id, [FromQuery] bool inline = false)
    {
        var command = new DownloadDocumentCommand(id, inline);
        var result = await Mediator.Send(command);

        if (result.Succeeded && result.Data != null)
        {
            if (inline)
            {
                Response.Headers.ContentDisposition = $"inline; filename=\"{result.Data.FileName}\"";
                return File(result.Data.Content, result.Data.ContentType);
            }

            return File(result.Data.Content, result.Data.ContentType, result.Data.FileName);
        }

        return HandleResult(result);
    }

    /// <summary>
    /// Update document verification / archive status
    /// </summary>
    [HttpPatch("{id}/status")]
    [SwaggerOperation(Summary = "Update document status")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateDocumentStatus(Guid id, [FromBody] UpdateDocumentStatusRequest request)
    {
        var command = new UpdateDocumentStatusCommand
        {
            Id = id,
            Status = request.Status,
            Remarks = request.Remarks
        };

        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Delete a document (soft delete)
    /// </summary>
    [HttpDelete("{id}")]
    [SwaggerOperation(Summary = "Delete a document")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteDocument(Guid id)
    {
        _logger.LogInformation("Deleting document: {Id}", id);
        var command = new DeleteDocumentCommand(id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }
}

public record UpdateDocumentStatusRequest(string Status, string? Remarks = null);
