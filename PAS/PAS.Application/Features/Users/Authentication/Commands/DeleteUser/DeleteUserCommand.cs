using Application.Common.Security;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;
using Application.Common.Interfaces;

namespace Application.Features.Users.Authentication.Commands;

[Authorize(Permissions = Permissions.Users.Delete)]
public record DeleteUserCommand(Guid Id) : IRequest<Result>;

public class DeleteUserCommandHandler : IRequestHandler<DeleteUserCommand, Result>
{
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;

    public DeleteUserCommandHandler(
        UserManager<ApplicationUser> userManager,
        IApplicationDbContext context,
        ICurrentUserService currentUser)
    {
        _userManager = userManager;
        _context = context;
        _currentUser = currentUser;
    }

    public async Task<Result> Handle(DeleteUserCommand request, CancellationToken cancellationToken)
    {
        var user = await _userManager.FindByIdAsync(request.Id.ToString());
        if (user == null) return Result.Failure("User not found.");

        var deleteResult = await _userManager.DeleteAsync(user);
        if (!deleteResult.Succeeded)
            return Result.Failure(string.Join("; ", deleteResult.Errors.Select(e => e.Description)));

        // Audit trail (best effort, never fails the delete)
        if (_currentUser.UserGuid.HasValue)
        {
            try
            {
                _context.AuditTrails.Add(new AuditTrail(
                    _currentUser.UserGuid.Value,
                    "DELETE",
                    "User",
                    request.Id));
                await _context.SaveChangesAsync(cancellationToken);
            }
            catch
            {
                // The user was deleted successfully; do not fail because of an audit problem.
            }
        }

        return Result.Success();
    }
}