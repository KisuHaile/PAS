using Application.Common.Security;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;
using Application.Common.Interfaces;

namespace Application.Features.Users.Authentication.Commands;

[Authorize(Permissions = Permissions.Users.Edit)]
public record ActivateUserCommand(Guid Id) : IRequest<Result>;

public class ActivateUserCommandHandler : IRequestHandler<ActivateUserCommand, Result>
{
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;

    public ActivateUserCommandHandler(
        UserManager<ApplicationUser> userManager,
        IApplicationDbContext context,
        ICurrentUserService currentUser)
    {
        _userManager = userManager;
        _context = context;
        _currentUser = currentUser;
    }

    public async Task<Result> Handle(ActivateUserCommand request, CancellationToken cancellationToken)
    {
        var user = await _userManager.FindByIdAsync(request.Id.ToString());
        if (user == null) return Result.Failure("User not found.");

        user.IsActive = true;
        var updateResult = await _userManager.UpdateAsync(user);
        if (!updateResult.Succeeded)
            return Result.Failure(string.Join("; ", updateResult.Errors.Select(e => e.Description)));

        // Audit trail (best effort, never fails the activation)
        if (_currentUser.UserGuid.HasValue)
        {
            try
            {
                _context.AuditTrails.Add(new AuditTrail(
                    _currentUser.UserGuid.Value,
                    "ACTIVATE",
                    "User",
                    request.Id));
                await _context.SaveChangesAsync(cancellationToken);
            }
            catch
            {
                // The user was activated successfully; do not fail because of an audit problem.
            }
        }

        return Result.Success();
    }
}