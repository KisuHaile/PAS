using Application.Common.Interfaces;
using Domain.Common;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace Application.Features.Common.Notifications.Commands.DeleteNotification;

public record DeleteNotificationCommand(Guid Id) : IRequest<Result>;

public class DeleteNotificationCommandHandler : IRequestHandler<DeleteNotificationCommand, Result>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;

    public DeleteNotificationCommandHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser)
    {
        _context = context;
        _currentUser = currentUser;
    }

    public async Task<Result> Handle(DeleteNotificationCommand request, CancellationToken cancellationToken)
    {
        var notification = await _context.Notifications
            .FirstOrDefaultAsync(n => n.Id == request.Id && !n.IsDeleted, cancellationToken);

        if (notification == null)
        {
            return Result.Failure($"Notification {request.Id} was not found.");
        }

        if (_currentUser.UserGuid.HasValue && notification.UserId != _currentUser.UserGuid.Value)
        {
            return Result.Failure("You can only delete your own notifications.");
        }

        notification.SoftDelete();
        notification.MarkUpdated();
        await _context.SaveChangesAsync(cancellationToken);

        return Result.Success();
    }
}
