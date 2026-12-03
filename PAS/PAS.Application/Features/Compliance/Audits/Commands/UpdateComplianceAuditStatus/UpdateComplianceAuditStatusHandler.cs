using MediatR;

namespace Application.Features.Compliance.Audits.Commands.UpdateComplianceAuditStatus;

public class UpdateComplianceAuditStatusHandler : IRequestHandler<UpdateComplianceAuditStatusCommand, Result>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;

    public UpdateComplianceAuditStatusHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser)
    {
        _context = context;
        _currentUser = currentUser;
    }

    public async Task<Result> Handle(UpdateComplianceAuditStatusCommand request, CancellationToken cancellationToken)
    {
        var audit = await _context.ComplianceAudits
            .FirstOrDefaultAsync(a => a.Id == request.Id && !a.IsDeleted, cancellationToken);

        if (audit == null)
        {
            throw new NotFoundException(nameof(ComplianceAudit), request.Id);
        }

        var targetStatus = request.Status.Trim();
        var isAdmin = _currentUser.IsInRole("Admin") || _currentUser.IsInRole("Super Admin");
        var userId = _currentUser.UserGuid ?? Guid.Empty;
        string auditAction;

        if (string.Equals(targetStatus, ComplianceAudit.StatusInProgress, StringComparison.OrdinalIgnoreCase))
        {
            if (!isAdmin && !_currentUser.HasPermission(Permissions.ComplianceAudits.Edit))
            {
                throw new ForbiddenAccessException("User does not have permission to start audits.");
            }

            if (!string.Equals(audit.Status, ComplianceAudit.StatusPlanned, StringComparison.OrdinalIgnoreCase))
            {
                return Result.Failure("Only Planned audits can be moved to In Progress.");
            }

            audit.Start();
            auditAction = "START_AUDIT";
        }
        else if (string.Equals(targetStatus, ComplianceAudit.StatusCompleted, StringComparison.OrdinalIgnoreCase))
        {
            if (!isAdmin && !_currentUser.HasPermission(Permissions.ComplianceAudits.Complete))
            {
                throw new ForbiddenAccessException("User does not have permission to complete audits.");
            }

            if (!string.Equals(audit.Status, ComplianceAudit.StatusInProgress, StringComparison.OrdinalIgnoreCase))
            {
                return Result.Failure("Only In Progress audits can be marked as Completed.");
            }

            if (string.IsNullOrWhiteSpace(request.Findings))
            {
                return Result.Failure("Findings are required to complete an audit.");
            }

            audit.Complete(request.Findings);
            auditAction = "COMPLETE_AUDIT";
        }
        else
        {
            return Result.Failure("Invalid status transition. Allowed transitions: Planned -> In Progress -> Completed.");
        }

        var auditTrail = new Domain.Common.AuditTrail(
            userId,
            auditAction,
            nameof(ComplianceAudit),
            audit.Id);
        _context.AuditTrails.Add(auditTrail);

        await _context.SaveChangesAsync(cancellationToken);

        return Result.Success();
    }
}
