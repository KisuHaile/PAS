using MediatR;

namespace Application.Features.Compliance.Audits.Commands.CreateComplianceAudit;

public class CreateComplianceAuditHandler : IRequestHandler<CreateComplianceAuditCommand, Result<Guid>>
{
    private const int MaxReferenceRetries = 5;
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;

    public CreateComplianceAuditHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser)
    {
        _context = context;
        _currentUser = currentUser;
    }

    public async Task<Result<Guid>> Handle(CreateComplianceAuditCommand request, CancellationToken cancellationToken)
    {
        var userId = _currentUser.UserGuid ?? Guid.Empty;
        var leadAuditor = !string.IsNullOrWhiteSpace(request.LeadAuditorName)
            ? request.LeadAuditorName.Trim()
            : (!string.IsNullOrWhiteSpace(_currentUser.EmployeeName)
                ? _currentUser.EmployeeName.Trim()
                : (!string.IsNullOrWhiteSpace(_currentUser.Username) ? _currentUser.Username.Trim() : "Compliance Officer"));

        var year = DateTime.UtcNow.Year;
        var prefix = $"AUD-{year}-";
        var nextSeq = await GetNextSequenceNumberAsync(prefix, cancellationToken);

        var audit = new ComplianceAudit(
            reference: $"{prefix}{nextSeq:D3}",
            title: request.Title,
            scope: request.Scope,
            leadAuditorName: leadAuditor,
            plannedStartDate: ComplianceAuditHelper.NormalizeUtcDate(request.PlannedStartDate),
            dueDate: ComplianceAuditHelper.NormalizeUtcDate(request.DueDate),
            createdById: userId,
            findings: request.Findings);

        var auditTrail = new Domain.Common.AuditTrail(
            userId,
            "CREATE_AUDIT",
            nameof(ComplianceAudit),
            audit.Id);

        _context.ComplianceAudits.Add(audit);
        _context.AuditTrails.Add(auditTrail);

        for (var attempt = 1; attempt <= MaxReferenceRetries; attempt++)
        {
            try
            {
                await _context.SaveChangesAsync(cancellationToken);
                return Result<Guid>.Success(audit.Id);
            }
            catch (DbUpdateException ex) when (attempt < MaxReferenceRetries && IsReferenceDuplicateConflict(ex))
            {
                var freshNext = await GetNextSequenceNumberAsync(prefix, cancellationToken);
                nextSeq = Math.Max(nextSeq + 1, freshNext);
                audit.UpdateReference($"{prefix}{nextSeq:D3}");
            }
        }

        return Result<Guid>.Failure("Unable to generate a unique audit reference. Please try again.");
    }

    private async Task<int> GetNextSequenceNumberAsync(string prefix, CancellationToken cancellationToken)
    {
        var existingRefs = await _context.ComplianceAudits
            .Where(a => !a.IsDeleted && a.Reference.StartsWith(prefix))
            .Select(a => a.Reference)
            .ToListAsync(cancellationToken);

        var maxSeq = 0;
        foreach (var reference in existingRefs)
        {
            if (reference.Length > prefix.Length &&
                int.TryParse(reference[prefix.Length..], out var num) &&
                num > maxSeq)
            {
                maxSeq = num;
            }
        }

        return maxSeq + 1;
    }

    private static bool IsReferenceDuplicateConflict(DbUpdateException ex)
    {
        var message = ex.InnerException?.Message ?? ex.Message;
        return message.Contains("IX_ComplianceAudits_Reference", StringComparison.OrdinalIgnoreCase)
               || message.Contains("duplicate key", StringComparison.OrdinalIgnoreCase)
               || message.Contains("UNIQUE KEY", StringComparison.OrdinalIgnoreCase)
               || message.Contains("unique index", StringComparison.OrdinalIgnoreCase);
    }
}
