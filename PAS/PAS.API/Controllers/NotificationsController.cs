using Application.Common.Interfaces;
using Application.Features.Common.Notifications.Commands.CreateNotification;
using Application.Features.Common.Notifications.Commands.DeleteNotification;
using Application.Features.Common.Notifications.Commands.MarkAllAsRead;
using Application.Features.Common.Notifications.Commands.MarkAsRead;
using Application.Features.Common.Notifications.Dtos;
using Application.Features.Common.Notifications.Queries.GetNotifications;
using Application.Features.Common.Notifications.Queries.GetUnreadCount;
using Domain.Common;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using PAS.API.Hubs;
using PAS.API.Models.Responses;
using Persistence.Identity;
using Swashbuckle.AspNetCore.Annotations;

namespace PAS.API.Controllers;

[Authorize]
public class NotificationsController : BaseApiController
{
    private readonly ILogger<NotificationsController> _logger;

    public NotificationsController(ILogger<NotificationsController> logger)
    {
        _logger = logger;
    }

    /// <summary>
    /// Get user notifications with pagination
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Get user notifications")]
    [ProducesResponseType(typeof(ApiResponse<NotificationListDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<NotificationListDto>>> GetNotifications(
        [FromQuery] bool? showOnlyUnread = null,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 20)
    {
        var query = new GetNotificationsQuery
        {
            ShowOnlyUnread = showOnlyUnread,
            PageNumber = pageNumber,
            PageSize = pageSize
        };

        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Get unread notifications count
    /// </summary>
    [HttpGet("unread-count")]
    [SwaggerOperation(Summary = "Get unread notifications count")]
    [ProducesResponseType(typeof(ApiResponse<int>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<int>>> GetUnreadCount()
    {
        var query = new GetUnreadCountQuery();
        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Create a notification for a user (used by admins to send messages
    /// such as password-reset instructions to a specific user).
    /// </summary>
    [HttpPost]
    [SwaggerOperation(Summary = "Create a notification for a user")]
    [ProducesResponseType(typeof(ApiResponse<Guid>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ApiResponse<Guid>>> CreateNotification(CreateNotificationCommand command)
    {
        _logger.LogInformation("Creating notification for user: {UserId}", command.UserId);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Mark notification as read
    /// </summary>
    [HttpPost("{id}/read")]
    [SwaggerOperation(Summary = "Mark notification as read")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> MarkAsRead(Guid id)
    {
        _logger.LogInformation("Marking notification as read: {Id}", id);
        var command = new MarkAsReadCommand(id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Mark all notifications as read
    /// </summary>
    [HttpPost("read-all")]
    [SwaggerOperation(Summary = "Mark all notifications as read")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    public async Task<IActionResult> MarkAllAsRead()
    {
        _logger.LogInformation("Marking all notifications as read");
        var command = new MarkAllAsReadCommand();
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Delete a notification
    /// </summary>
    [HttpDelete("{id}")]
    [SwaggerOperation(Summary = "Delete a notification")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteNotification(Guid id)
    {
        _logger.LogInformation("Deleting notification: {Id}", id);
        var command = new DeleteNotificationCommand(id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    public record NotifyAdminsRequest(string Message);

    /// <summary>
    /// Send a notification from Storekeeper/operational workflow to all active Admins.
    /// </summary>
    [HttpPost("notify-admins")]
    [SwaggerOperation(Summary = "Notify all active admins")]
    [ProducesResponseType(typeof(ApiResponse<int>), StatusCodes.Status200OK)]
    public async Task<IActionResult> NotifyAdmins(
        [FromBody] NotifyAdminsRequest request,
        [FromServices] UserManager<ApplicationUser> userManager,
        [FromServices] IApplicationDbContext context,
        [FromServices] IHubContext<NotificationHub> hubContext,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request?.Message))
        {
            return BadRequest(ApiResponse<object>.ErrorResponse("Message is required.", 400));
        }

        var admins = await userManager.GetUsersInRoleAsync("Admin");
        var count = 0;
        Guid? firstId = null;

        foreach (var admin in admins)
        {
            if (admin.IsActive && Guid.TryParse(admin.Id, out var adminGuid))
            {
                var notif = new Notification(adminGuid, request.Message.Trim());
                context.Notifications.Add(notif);
                firstId ??= notif.Id;
                count++;
            }
        }

        if (count > 0)
        {
            await context.SaveChangesAsync(cancellationToken);
            await hubContext.Clients.All.SendAsync("ReceiveNotification", new
            {
                Id = firstId ?? Guid.NewGuid(),
                Message = request.Message.Trim(),
                Type = "info",
                SentDate = DateTime.UtcNow
            }, cancellationToken);
            await hubContext.Clients.All.SendAsync("EntityChanged", new
            {
                EntityType = "Notification",
                Action = "created",
                EntityId = firstId ?? Guid.Empty,
                Timestamp = DateTime.UtcNow
            }, cancellationToken);
        }

        return Ok(ApiResponse<int>.SuccessResponse(count, "Admin notifications sent."));
    }
}