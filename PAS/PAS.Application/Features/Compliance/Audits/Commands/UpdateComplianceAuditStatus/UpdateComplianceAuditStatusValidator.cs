using FluentValidation;

namespace Application.Features.Compliance.Audits.Commands.UpdateComplianceAuditStatus;

public class UpdateComplianceAuditStatusValidator : AbstractValidator<UpdateComplianceAuditStatusCommand>
{
    public UpdateComplianceAuditStatusValidator()
    {
        RuleFor(v => v.Id)
            .NotEmpty().WithMessage("Audit ID is required.");

        RuleFor(v => v.Status)
            .NotEmpty().WithMessage("Target status is required.")
            .Must(s => string.Equals(s?.Trim(), ComplianceAudit.StatusInProgress, StringComparison.OrdinalIgnoreCase) ||
                       string.Equals(s?.Trim(), ComplianceAudit.StatusCompleted, StringComparison.OrdinalIgnoreCase))
            .WithMessage("Status transition target must be 'In Progress' or 'Completed'.");

        When(v => string.Equals(v.Status?.Trim(), ComplianceAudit.StatusCompleted, StringComparison.OrdinalIgnoreCase), () =>
        {
            RuleFor(v => v.Findings)
                .NotEmpty().WithMessage("Findings are required to complete an audit.")
                .MaximumLength(2000).WithMessage("Findings must not exceed 2000 characters.");
        });
    }
}
