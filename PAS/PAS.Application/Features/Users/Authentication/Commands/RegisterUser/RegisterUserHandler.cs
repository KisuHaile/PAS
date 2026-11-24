using MediatR;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;

namespace Application.Features.Users.Authentication.Commands;

public class RegisterUserCommandHandler : IRequestHandler<RegisterUserCommand, Result<Guid>>
{
    private readonly IApplicationDbContext _context;
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly RoleManager<ApplicationRole> _roleManager;
    private readonly ICurrentUserService _currentUser;

    public RegisterUserCommandHandler(
        IApplicationDbContext context,
        UserManager<ApplicationUser> userManager,
        RoleManager<ApplicationRole> roleManager,
        ICurrentUserService currentUser)
    {
        _context = context;
        _userManager = userManager;
        _roleManager = roleManager;
        _currentUser = currentUser;
    }

    public async Task<Result<Guid>> Handle(RegisterUserCommand request, CancellationToken cancellationToken)
    {
        // Check if username already exists in Identity
        var existingIdentityUsername = await _userManager.FindByNameAsync(request.Username);
        if (existingIdentityUsername != null)
        {
            return Result<Guid>.Failure($"Username '{request.Username}' is already taken.");
        }

        // Check if email already exists in Identity
        var existingIdentityEmail = await _userManager.FindByEmailAsync(request.Email);
        if (existingIdentityEmail != null)
        {
            return Result<Guid>.Failure($"Email '{request.Email}' is already registered.");
        }

        var employeeCode = await GetOrGenerateEmployeeCodeAsync(request.EmployeeCode, cancellationToken);

        var existingEmployeeCode = await _context.Employees
            .AnyAsync(e => e.EmployeeCode == employeeCode && !e.IsDeleted, cancellationToken);

        if (existingEmployeeCode)
        {
            return Result<Guid>.Failure($"Employee with code '{employeeCode}' already exists.");
        }

        var roleName = string.IsNullOrWhiteSpace(request.RoleName)
            ? "Employee"
            : request.RoleName.Trim();

        var identityRole = await _roleManager.FindByNameAsync(roleName);
        if (identityRole == null)
        {
            return Result<Guid>.Failure($"Role '{roleName}' does not exist. Dynamic role creation is disabled.");
        }

        // Create Identity user in AspNetUsers
        var identityUser = new ApplicationUser
        {
            UserName = request.Username,
            Email = request.Email,
            FullName = request.FullName,
            PhoneNumber = request.PhoneNumber,
            IsActive = true,
            EmailConfirmed = true
        };

        var identityCreateResult = await _userManager.CreateAsync(identityUser, request.Password);
        if (!identityCreateResult.Succeeded)
        {
            var errors = string.Join("; ", identityCreateResult.Errors.Select(e => e.Description));
            return Result<Guid>.Failure($"User registration failed: {errors}");
        }

        var addToRoleResult = await _userManager.AddToRoleAsync(identityUser, roleName);
        if (!addToRoleResult.Succeeded)
        {
            await _userManager.DeleteAsync(identityUser);
            var errors = string.Join("; ", addToRoleResult.Errors.Select(e => e.Description));
            return Result<Guid>.Failure($"Role assignment failed: {errors}");
        }

        try
        {
            var employee = new Domain.Users.Employee(
                employeeCode,
                request.FullName,
                request.Department,
                request.Email,
                position: roleName);

            _context.Employees.Add(employee);
            await _context.SaveChangesAsync(cancellationToken);
        }
        catch (Exception ex)
        {
            await _userManager.DeleteAsync(identityUser);
            return Result<Guid>.Failure($"Registration failed while saving employee record: {ex.Message}");
        }

        // Audit trail: record who created this user (best effort, never fails the registration)
        if (_currentUser.UserGuid.HasValue && Guid.TryParse(identityUser.Id, out var createdUserId))
        {
            try
            {
                _context.AuditTrails.Add(new AuditTrail(
                    _currentUser.UserGuid.Value,
                    "CREATE",
                    "User",
                    createdUserId));
                await _context.SaveChangesAsync(cancellationToken);
            }
            catch
            {
                // The user was created successfully; do not roll back because of an audit failure.
            }
        }

        return Guid.TryParse(identityUser.Id, out var userId)
            ? Result<Guid>.Success(userId)
            : Result<Guid>.Success(Guid.Empty);
    }

    private async Task<string> GetOrGenerateEmployeeCodeAsync(string? requestedCode, CancellationToken cancellationToken)
    {
        if (!string.IsNullOrWhiteSpace(requestedCode))
            return requestedCode.Trim();

        string code;
        do
        {
            code = $"EMP-{DateTime.UtcNow.Ticks.ToString()[^10..]}";
        }
        while (await _context.Employees.AnyAsync(e => e.EmployeeCode == code && !e.IsDeleted, cancellationToken));

        return code;
    }
}