using Application.Features.Users.Roles.Commands.CreateRole;
using Application.Features.Users.Roles.Commands.DeleteRole;
using Application.Features.Users.Roles.Commands.UpdateRole;
using Application.Features.Users.Roles.Dtos;
using Application.Features.Users.Roles.Queries;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using PAS.API.Hubs;
using PAS.API.Models.Responses;
using Persistence.Identity;
using Swashbuckle.AspNetCore.Annotations;
using System.Security.Claims;

namespace PAS.API.Controllers;

[Authorize]
public class RolesController : BaseApiController
{
    private readonly ILogger<RolesController> _logger;
    private readonly IHubContext<NotificationHub> _hubContext;
    private readonly RoleManager<ApplicationRole> _roleManager;

    public RolesController(
        ILogger<RolesController> logger,
        IHubContext<NotificationHub> hubContext,
        RoleManager<ApplicationRole> roleManager)
    {
        _logger = logger;
        _hubContext = hubContext;
        _roleManager = roleManager;
    }

    private Task BroadcastRoleChange(string action, Guid entityId) =>
        _hubContext.Clients.All.SendAsync("EntityChanged", new
        {
            EntityType = "Role",
            Action = action,
            EntityId = entityId,
            Timestamp = DateTime.UtcNow
        });

    /// <summary>
    /// Get all roles
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Get all roles")]
    [ProducesResponseType(typeof(ApiResponse<List<RoleDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<List<RoleDto>>>> GetRoles(
        [FromQuery] string? searchTerm = null)
    {
        var query = new GetRolesQuery
        {
            SearchTerm = searchTerm
        };

        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Get user roles
    /// </summary>
    [HttpGet("user/{userId}")]
    [SwaggerOperation(Summary = "Get user roles")]
    [ProducesResponseType(typeof(ApiResponse<UserRoleDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<UserRoleDto>>> GetUserRoles(Guid userId)
    {
        var query = new GetUserRolesQuery(userId);
        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Create a new role
    /// </summary>
    [HttpPost]
    [SwaggerOperation(Summary = "Create a new role")]
    [ProducesResponseType(typeof(ApiResponse<Guid>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ApiResponse<Guid>>> CreateRole(CreateRoleCommand command)
    {
        _logger.LogInformation("Creating new role: {Name}", command.RoleName);
        var result = await Mediator.Send(command);
        if (result.Succeeded) await BroadcastRoleChange("created", result.Data);
        return HandleResult(result);
    }

    /// <summary>
    /// Update an existing role
    /// </summary>
    [HttpPut("{id}")]
    [SwaggerOperation(Summary = "Update an existing role")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateRole(Guid id, UpdateRoleCommand command)
    {
        if (id != command.Id)
        {
            return BadRequest(ApiResponse<object>.ErrorResponse("ID mismatch", 400));
        }

        _logger.LogInformation("Updating role: {Id}", id);
        var result = await Mediator.Send(command);
        if (result.Succeeded) await BroadcastRoleChange("updated", id);
        return HandleResult(result);
    }

    /// <summary>
    /// Update permissions assigned to a role
    /// </summary>
    [HttpPut("{id}/permissions")]
    [Authorize(Roles = "Admin")]
    [SwaggerOperation(Summary = "Update role permissions")]
    public async Task<IActionResult> UpdateRolePermissions(Guid id, [FromBody] UpdateRolePermissionsRequest request)
    {
        var role = await _roleManager.FindByIdAsync(id.ToString());
        if (role == null)
        {
            return NotFound(ApiResponse<object>.ErrorResponse("Role not found.", 404));
        }

        var existingClaims = (await _roleManager.GetClaimsAsync(role))
            .Where(c => c.Type == "Permission")
            .ToList();
        foreach (var claim in existingClaims)
        {
            await _roleManager.RemoveClaimAsync(role, claim);
        }

        var nextPerms = (request.Permissions ?? new List<string>())
            .Where(p => !string.IsNullOrWhiteSpace(p))
            .Select(p => p.Trim())
            .Distinct(StringComparer.Ordinal)
            .ToList();

        foreach (var perm in nextPerms)
        {
            await _roleManager.AddClaimAsync(role, new Claim("Permission", perm));
        }

        await BroadcastRoleChange("updated", id);
        return Ok(ApiResponse<List<string>>.SuccessResponse(nextPerms, "Role permissions updated successfully."));
    }

    /// <summary>
    /// Reset a role's permissions back to default matrix
    /// </summary>
    [HttpPost("{id}/permissions/reset")]
    [Authorize(Roles = "Admin")]
    [SwaggerOperation(Summary = "Reset role permissions to default")]
    public async Task<IActionResult> ResetRolePermissions(Guid id)
    {
        var role = await _roleManager.FindByIdAsync(id.ToString());
        if (role == null)
        {
            return NotFound(ApiResponse<object>.ErrorResponse("Role not found.", 404));
        }

        var existingClaims = (await _roleManager.GetClaimsAsync(role))
            .Where(c => c.Type == "Permission")
            .ToList();
        foreach (var claim in existingClaims)
        {
            await _roleManager.RemoveClaimAsync(role, claim);
        }

        var defaults = global::Application.Constants.SystemRoles.RolePermissions.GetForRole(role.Name).ToList();
        await BroadcastRoleChange("updated", id);
        return Ok(ApiResponse<List<string>>.SuccessResponse(defaults, "Role permissions reset to defaults."));
    }

    public record UpdateRolePermissionsRequest(List<string> Permissions);

    /// <summary>
    /// Delete a role
    /// </summary>
    [HttpDelete("{id}")]
    [SwaggerOperation(Summary = "Delete a role")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteRole(Guid id)
    {
        _logger.LogInformation("Deleting role: {Id}", id);
        var command = new DeleteRoleCommand(id);
        var result = await Mediator.Send(command);
        if (result.Succeeded) await BroadcastRoleChange("deleted", id);
        return HandleResult(result);
    }
}