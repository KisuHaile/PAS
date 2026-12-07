using Application.Features.Receiving.Inspections.Commands.CreateInspection;
using Application.Features.Receiving.Inspections.Dtos;
using Application.Features.Receiving.Inspections.Queries.GetInspectionById;
using Application.Features.Receiving.Inspections.Queries.GetInspections;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using PAS.API.Configurations;
using PAS.API.Models.Responses;
using PAS.API.Services;
using Persistence.Context;
using Persistence.Identity;
using Swashbuckle.AspNetCore.Annotations;
using System.Text.Json;

namespace PAS.API.Controllers;

[Authorize]
public class InspectionsController : BaseApiController
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private readonly ILogger<InspectionsController> _logger;
    private readonly FileStorageSettings _fileStorage;

    public InspectionsController(
        ILogger<InspectionsController> logger,
        IOptions<FileStorageSettings> fileStorageOptions)
    {
        _logger = logger;
        _fileStorage = fileStorageOptions.Value;
    }

    private sealed class GrnAssignmentRecord
    {
        public Guid ReceivingNoteId { get; set; }
        public string AssigneeUserId { get; set; } = string.Empty;
        public string AssigneeName { get; set; } = string.Empty;
    }

    private async Task<Dictionary<Guid, GrnAssignmentRecord>> ReadAssignmentsByNoteAsync(CancellationToken ct)
    {
        var baseDir = !string.IsNullOrWhiteSpace(_fileStorage.LocalPath)
            ? Path.GetFullPath(_fileStorage.LocalPath)
            : Path.Combine(AppContext.BaseDirectory, "App_Data");
        var path = Path.Combine(baseDir, "grn-inspector-assignments.json");
        if (!System.IO.File.Exists(path))
            return new Dictionary<Guid, GrnAssignmentRecord>();

        try
        {
            var json = await System.IO.File.ReadAllTextAsync(path, ct);
            var list = JsonSerializer.Deserialize<List<GrnAssignmentRecord>>(json, JsonOpts) ?? new();
            return list.GroupBy(x => x.ReceivingNoteId).ToDictionary(g => g.Key, g => g.Last());
        }
        catch
        {
            return new Dictionary<Guid, GrnAssignmentRecord>();
        }
    }

    private static string ResolveInspectorDisplayName(
        Guid inspectorId,
        Guid receivingNoteId,
        IReadOnlyDictionary<string, string> fullNameMap,
        IReadOnlyDictionary<Guid, GrnAssignmentRecord> assignments)
    {
        if (assignments.TryGetValue(receivingNoteId, out var assign))
        {
            if (!string.IsNullOrWhiteSpace(assign.AssigneeUserId) &&
                fullNameMap.TryGetValue(assign.AssigneeUserId, out var assignedFull) &&
                !string.IsNullOrWhiteSpace(assignedFull))
            {
                return assignedFull;
            }
            if (!string.IsNullOrWhiteSpace(assign.AssigneeName))
            {
                return assign.AssigneeName;
            }
        }

        var key = inspectorId.ToString();
        if (fullNameMap.TryGetValue(key, out var resolved) && !string.IsNullOrWhiteSpace(resolved))
        {
            return resolved;
        }

        return string.Empty;
    }

    /// <summary>
    /// Get all inspections with pagination
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Get all inspections")]
    [ProducesResponseType(typeof(ApiResponse<PaginatedResponse<InspectionDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<PaginatedResponse<InspectionDto>>>> GetInspections(
        [FromServices] UserManager<ApplicationUser> userManager,
        [FromServices] ApplicationDbContext db,
        [FromQuery] Guid? receivingNoteId = null,
        [FromQuery] bool? isPassed = null,
        [FromQuery] DateTime? fromDate = null,
        [FromQuery] DateTime? toDate = null,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 10,
        CancellationToken cancellationToken = default)
    {
        var query = new GetInspectionsQuery
        {
            ReceivingNoteId = receivingNoteId,
            IsPassed = isPassed,
            FromDate = fromDate,
            ToDate = toDate,
            PageNumber = pageNumber,
            PageSize = pageSize
        };

        var result = await Mediator.Send(query, cancellationToken);

        if (result.Succeeded && result.Data != null)
        {
            var fullNameMap = await UserFullNameResolver.BuildFullNameLookupAsync(userManager, db, cancellationToken);
            var assignments = await ReadAssignmentsByNoteAsync(cancellationToken);

            foreach (var item in result.Data.Items)
            {
                var name = ResolveInspectorDisplayName(item.InspectorId, item.ReceivingNoteId, fullNameMap, assignments);
                if (!string.IsNullOrWhiteSpace(name))
                {
                    item.InspectorName = name;
                }
            }

            var paginatedResponse = new PaginatedResponse<InspectionDto>
            {
                Items = result.Data.Items,
                PageNumber = result.Data.PageNumber,
                TotalPages = result.Data.TotalPages,
                TotalCount = result.Data.TotalCount,
                HasPreviousPage = result.Data.HasPreviousPage,
                HasNextPage = result.Data.HasNextPage
            };
            return Ok(ApiResponse<PaginatedResponse<InspectionDto>>.SuccessResponse(paginatedResponse));
        }

        return HandleResult(result);
    }

    /// <summary>
    /// Get inspection by ID
    /// </summary>
    [HttpGet("{id}")]
    [SwaggerOperation(Summary = "Get inspection by ID")]
    [ProducesResponseType(typeof(ApiResponse<InspectionDetailDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ApiResponse<InspectionDetailDto>>> GetInspectionById(
        Guid id,
        [FromServices] UserManager<ApplicationUser> userManager,
        [FromServices] ApplicationDbContext db,
        CancellationToken cancellationToken = default)
    {
        var query = new GetInspectionByIdQuery(id);
        var result = await Mediator.Send(query, cancellationToken);

        if (result.Succeeded && result.Data != null)
        {
            var fullNameMap = await UserFullNameResolver.BuildFullNameLookupAsync(userManager, db, cancellationToken);
            var assignments = await ReadAssignmentsByNoteAsync(cancellationToken);
            var name = ResolveInspectorDisplayName(result.Data.InspectorId, result.Data.ReceivingNoteId, fullNameMap, assignments);
            if (!string.IsNullOrWhiteSpace(name))
            {
                result.Data.InspectorName = name;
            }
        }

        return HandleResult(result);
    }

    /// <summary>
    /// Create a new inspection
    /// </summary>
    [HttpPost]
    [SwaggerOperation(Summary = "Create a new inspection")]
    [ProducesResponseType(typeof(ApiResponse<Guid>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ApiResponse<Guid>>> CreateInspection(CreateInspectionCommand command)
    {
        _logger.LogInformation("Creating inspection for receiving note: {ReceivingNoteId}", command.ReceivingNoteId);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }
}
