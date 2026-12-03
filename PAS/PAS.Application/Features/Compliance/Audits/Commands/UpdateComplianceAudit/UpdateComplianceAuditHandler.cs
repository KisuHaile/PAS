using MediatR;

namespace Application.Features.Compliance.Audits.Commands.UpdateComplianceAudit;

public class UpdateComplianceAuditHandler : IRequestHandler<UpdateComplianceAuditCommand, Result>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;

    public UpdateComplianceAuditHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser)
    {
        _context = context;
        _currentUser = currentUser;
    }

    public async Task<Result> Handle(UpdateComplianceAuditCommand request, CancellationToken cancellationToken)
    {
        var audit = await _context.ComplianceAudits
            .FirstOrDefaultAsync(a => a.Id == request.Id && !a.IsDeleted, cancellationToken);

        if (audit == null)
        {
            throw new NotFoundException(nameof(ComplianceAudit), request.Id);
        }

        if (string.Equals(audit.Status, ComplianceAudit.StatusCompleted, StringComparison.OrdinalIgnoreCase))
        {
            return Result.Failure("Completed audits cannot be edited.");
        }

        audit.UpdateDetails(
            request.Title,
            request.Scope,
            request.LeadAuditorName,
            ComplianceAuditHelper.NormalizeUtcDate(request.PlannedStartDate),
            ComplianceAuditHelper.NormalizeUtcDate(request.DueDate),
            request.Findings);

        var userId = _currentUser.UserGuid ?? Guid.Empty;
        var auditTrail = new Domain.Common.AuditTrail(
            userId,
            "UPDATE_AUDIT",
            nameof(ComplianceAudit),
            audit.Id);
        _context.AuditTrails.Add(auditTrail);

        await _context.SaveChangesAsync(cancellationToken);

        return Result.Success();
    }
}
