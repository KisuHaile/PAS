using Application.Common.Interfaces;
using Application.Features.Receiving.ReceivingNotes.Commands;
using Application.Features.Receiving.ReceivingNotes.Dtos;
using Application.Features.Receiving.ReceivingNotes.Queries;
using Domain.Common;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PAS.API.Configurations;
using PAS.API.Hubs;
using PAS.API.Models.Responses;
using PAS.API.Services;
using Persistence.Context;
using Persistence.Identity;
using Swashbuckle.AspNetCore.Annotations;
using System.Text.Json;

namespace PAS.API.Controllers;

[Authorize]
public class ReceivingNotesController : BaseApiController
{
    private static readonly SemaphoreSlim AssignmentFileLock = new(1, 1);
    private static readonly JsonSerializerOptions AssignmentJsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    private readonly ILogger<ReceivingNotesController> _logger;
    private readonly FileStorageSettings _fileStorage;

    public ReceivingNotesController(
        ILogger<ReceivingNotesController> logger,
        IOptions<FileStorageSettings> fileStorageOptions)
    {
        _logger = logger;
        _fileStorage = fileStorageOptions.Value;
    }

    public record AssignableInspectorDto(string UserId, string Username, string FullName, string Email, string Role);

    public class GrnInspectorAssignment
    {
        public Guid ReceivingNoteId { get; set; }
        public string GRNNumber { get; set; } = string.Empty;
        public string AssigneeUserId { get; set; } = string.Empty;
        public string AssigneeName { get; set; } = string.Empty;
        public string AssigneeRole { get; set; } = string.Empty;
        public string AssignedByName { get; set; } = string.Empty;
        public string Notes { get; set; } = string.Empty;
        public DateTime AssignedAt { get; set; }
    }

    public record AssignInspectorRequest(string AssigneeUserId, string? AssigneeName, string? AssigneeRole, string? Notes);

    private string GetAssignmentsPath()
    {
        var baseDir = !string.IsNullOrWhiteSpace(_fileStorage.LocalPath)
            ? Path.GetFullPath(_fileStorage.LocalPath)
            : Path.Combine(AppContext.BaseDirectory, "App_Data");
        Directory.CreateDirectory(baseDir);
        return Path.Combine(baseDir, "grn-inspector-assignments.json");
    }

    private async Task<List<GrnInspectorAssignment>> ReadAssignmentsAsync(CancellationToken ct)
    {
        var path = GetAssignmentsPath();
        if (!System.IO.File.Exists(path))
            return new List<GrnInspectorAssignment>();
        var json = await System.IO.File.ReadAllTextAsync(path, ct);
        if (string.IsNullOrWhiteSpace(json))
            return new List<GrnInspectorAssignment>();
        return JsonSerializer.Deserialize<List<GrnInspectorAssignment>>(json, AssignmentJsonOpts)
               ?? new List<GrnInspectorAssignment>();
    }

    private async Task WriteAssignmentsAsync(List<GrnInspectorAssignment> items, CancellationToken ct)
    {
        var path = GetAssignmentsPath();
        var json = JsonSerializer.Serialize(items, AssignmentJsonOpts);
        await System.IO.File.WriteAllTextAsync(path, json, ct);
    }

    /// <summary>
    /// Get all receiving notes with pagination
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Get all receiving notes")]
    [ProducesResponseType(typeof(ApiResponse<PaginatedResponse<ReceivingNoteListDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<PaginatedResponse<ReceivingNoteListDto>>>> GetReceivingNotes(
        [FromQuery] string? status = null,
        [FromQuery] Guid? supplierId = null,
        [FromQuery] DateTime? fromDate = null,
        [FromQuery] DateTime? toDate = null,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 10)
    {
        var query = new GetReceivingNotesQuery
        {
            Status = status,
            SupplierId = supplierId,
            FromDate = fromDate,
            ToDate = toDate,
            PageNumber = pageNumber,
            PageSize = pageSize
        };

        var result = await Mediator.Send(query);

        if (result.Succeeded && result.Data != null)
        {
            var paginatedResponse = new PaginatedResponse<ReceivingNoteListDto>
            {
                Items = result.Data.Items,
                PageNumber = result.Data.PageNumber,
                TotalPages = result.Data.TotalPages,
                TotalCount = result.Data.TotalCount,
                HasPreviousPage = result.Data.HasPreviousPage,
                HasNextPage = result.Data.HasNextPage
            };
            return Ok(ApiResponse<PaginatedResponse<ReceivingNoteListDto>>.SuccessResponse(paginatedResponse));
        }

        return HandleResult(result);
    }

    /// <summary>
    /// Get receiving note by ID
    /// </summary>
    [HttpGet("{id}")]
    [SwaggerOperation(Summary = "Get receiving note by ID")]
    [ProducesResponseType(typeof(ApiResponse<ReceivingNoteDetailDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ApiResponse<ReceivingNoteDetailDto>>> GetReceivingNoteById(Guid id)
    {
        var query = new GetReceivingNoteByIdQuery(id);
        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Create a new receiving note
    /// </summary>
    [HttpPost]
    [SwaggerOperation(Summary = "Create a new receiving note")]
    [ProducesResponseType(typeof(ApiResponse<Guid>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ApiResponse<Guid>>> CreateReceivingNote(CreateReceivingNoteCommand command)
    {
        _logger.LogInformation("Creating new receiving note: {GRNNumber}", command.GRNNumber);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Approve receiving note
    /// </summary>
    [HttpPost("{id}/approve")]
    [SwaggerOperation(Summary = "Approve receiving note")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ApproveReceivingNote(Guid id, ApproveReceivingNoteCommand command)
    {
        if (id != command.Id)
        {
            return BadRequest(ApiResponse<object>.ErrorResponse("ID mismatch", 400));
        }

        _logger.LogInformation("Approving receiving note: {Id}", id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Get active Managers and StoreKeepers available for GRN inspection assignment
    /// </summary>
    [HttpGet("assignable-inspectors")]
    [SwaggerOperation(Summary = "Get Managers and StoreKeepers assignable to inspect a GRN")]
    public async Task<ActionResult<ApiResponse<List<AssignableInspectorDto>>>> GetAssignableInspectors(
        [FromServices] UserManager<ApplicationUser> userManager,
        [FromServices] ApplicationDbContext db,
        CancellationToken cancellationToken = default)
    {
        var fullNameMap = await UserFullNameResolver.BuildFullNameLookupAsync(userManager, db, cancellationToken);
        var list = new List<AssignableInspectorDto>();
        foreach (var roleName in new[] { "Manager", "StoreKeeper" })
        {
            var users = await userManager.GetUsersInRoleAsync(roleName);
            foreach (var u in users)
            {
                if (!u.IsActive) continue;
                if (list.Any(x => x.UserId == u.Id)) continue;
                var fullName = fullNameMap.TryGetValue(u.Id, out var fn) && !string.IsNullOrWhiteSpace(fn)
                    ? fn
                    : (!string.IsNullOrWhiteSpace(u.FullName) ? u.FullName : (u.UserName ?? roleName));
                list.Add(new AssignableInspectorDto(
                    u.Id,
                    u.UserName ?? string.Empty,
                    fullName,
                    u.Email ?? string.Empty,
                    roleName));
            }
        }

        return Ok(ApiResponse<List<AssignableInspectorDto>>.SuccessResponse(
            list.OrderBy(x => x.Role).ThenBy(x => x.FullName).ToList()));
    }

    /// <summary>
    /// Get all GRN inspector assignments
    /// </summary>
    [HttpGet("assignments")]
    [SwaggerOperation(Summary = "Get GRN inspector assignments")]
    public async Task<ActionResult<ApiResponse<List<GrnInspectorAssignment>>>> GetAssignments(
        [FromServices] UserManager<ApplicationUser> userManager,
        [FromServices] ApplicationDbContext db,
        CancellationToken cancellationToken = default)
    {
        var fullNameMap = await UserFullNameResolver.BuildFullNameLookupAsync(userManager, db, cancellationToken);
        await AssignmentFileLock.WaitAsync(cancellationToken);
        try
        {
            var items = await ReadAssignmentsAsync(cancellationToken);
            foreach (var item in items)
            {
                if (!string.IsNullOrWhiteSpace(item.AssigneeUserId) &&
                    fullNameMap.TryGetValue(item.AssigneeUserId, out var fn) &&
                    !string.IsNullOrWhiteSpace(fn))
                {
                    item.AssigneeName = fn;
                }
            }
            return Ok(ApiResponse<List<GrnInspectorAssignment>>.SuccessResponse(items));
        }
        finally
        {
            AssignmentFileLock.Release();
        }
    }

    /// <summary>
    /// Assign a Manager or StoreKeeper to inspect a GRN
    /// </summary>
    [HttpPost("{id:guid}/assign-inspector")]
    [Authorize(Roles = "Admin,Manager,StoreKeeper")]
    [SwaggerOperation(Summary = "Assign a Manager or StoreKeeper to inspect a GRN")]
    public async Task<IActionResult> AssignInspector(
        Guid id,
        [FromBody] AssignInspectorRequest request,
        [FromServices] UserManager<ApplicationUser> userManager,
        [FromServices] ApplicationDbContext db,
        [FromServices] IApplicationDbContext context,
        [FromServices] ICurrentUserService currentUser,
        [FromServices] IHubContext<NotificationHub> hubContext,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(request?.AssigneeUserId))
            return BadRequest(ApiResponse<object>.ErrorResponse("Assignee user ID is required.", 400));

        var grn = await context.ReceivingNotes
            .AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted, cancellationToken);
        if (grn == null)
            return NotFound(ApiResponse<object>.ErrorResponse("Receiving note not found.", 404));

        var fullNameMap = await UserFullNameResolver.BuildFullNameLookupAsync(userManager, db, cancellationToken);
        var user = await userManager.FindByIdAsync(request.AssigneeUserId.Trim());
        var assigneeName = fullNameMap.TryGetValue(request.AssigneeUserId.Trim(), out var resolvedName) && !string.IsNullOrWhiteSpace(resolvedName)
            ? resolvedName
            : (!string.IsNullOrWhiteSpace(request.AssigneeName)
                ? request.AssigneeName.Trim()
                : (!string.IsNullOrWhiteSpace(user?.FullName) ? user!.FullName : (user?.UserName ?? "Inspector")));
        var roles = user != null ? await userManager.GetRolesAsync(user) : new List<string>();
        var assigneeRole = !string.IsNullOrWhiteSpace(request.AssigneeRole)
            ? request.AssigneeRole.Trim()
            : (roles.FirstOrDefault() ?? "Inspector");
        var assignedBy = currentUser.EmployeeName ?? currentUser.Username ?? "Admin";

        var assignment = new GrnInspectorAssignment
        {
            ReceivingNoteId = id,
            GRNNumber = grn.GRNNumber,
            AssigneeUserId = request.AssigneeUserId.Trim(),
            AssigneeName = assigneeName,
            AssigneeRole = assigneeRole,
            AssignedByName = assignedBy,
            Notes = request.Notes?.Trim() ?? string.Empty,
            AssignedAt = DateTime.UtcNow
        };

        await AssignmentFileLock.WaitAsync(cancellationToken);
        try
        {
            var items = await ReadAssignmentsAsync(cancellationToken);
            items.RemoveAll(x => x.ReceivingNoteId == id);
            items.Add(assignment);
            await WriteAssignmentsAsync(items, cancellationToken);
        }
        finally
        {
            AssignmentFileLock.Release();
        }

        Guid? notifId = null;
        var notifMessage = $"GRN {grn.GRNNumber} has been assigned to you ({assigneeRole}: {assigneeName}) for quality inspection by {assignedBy}.";
        if (!string.IsNullOrWhiteSpace(assignment.Notes))
        {
            notifMessage += $" Notes: {assignment.Notes}";
        }

        if (Guid.TryParse(assignment.AssigneeUserId, out var targetGuid))
        {
            var notif = new Notification(targetGuid, notifMessage);
            context.Notifications.Add(notif);
            notifId = notif.Id;
        }

        if (currentUser.UserGuid.HasValue)
        {
            context.AuditTrails.Add(new AuditTrail(
                currentUser.UserGuid.Value,
                "ASSIGN_INSPECTOR",
                "ReceivingNote",
                id));
        }

        await context.SaveChangesAsync(cancellationToken);

        await hubContext.Clients.All.SendAsync("ReceiveNotification", new
        {
            Id = notifId ?? Guid.NewGuid(),
            Message = notifMessage,
            Type = "info",
            SentDate = DateTime.UtcNow
        }, cancellationToken);

        await hubContext.Clients.All.SendAsync("EntityChanged", new
        {
            EntityType = "ReceivingNote",
            Action = "updated",
            EntityId = id,
            Timestamp = DateTime.UtcNow
        }, cancellationToken);

        await hubContext.Clients.All.SendAsync("EntityChanged", new
        {
            EntityType = "Notification",
            Action = "created",
            EntityId = notifId ?? Guid.Empty,
            Timestamp = DateTime.UtcNow
        }, cancellationToken);

        return Ok(ApiResponse<GrnInspectorAssignment>.SuccessResponse(assignment, $"Assigned {assigneeName} ({assigneeRole}) to inspect {grn.GRNNumber}."));
    }
}