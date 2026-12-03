using FluentValidation;

namespace Application.Features.Compliance.Audits.Commands.CreateComplianceAudit;

public class CreateComplianceAuditValidator : AbstractValidator<CreateComplianceAuditCommand>
{
    public CreateComplianceAuditValidator()
    {
        RuleFor(v => v.Title)
            .NotEmpty().WithMessage("Audit title is required.")
            .MaximumLength(200).WithMessage("Title must not exceed 200 characters.");

        RuleFor(v => v.Scope)
            .NotEmpty().WithMessage("Audit scope or module is required.")
            .MaximumLength(200).WithMessage("Scope must not exceed 200 characters.");

        RuleFor(v => v.LeadAuditorName)
            .MaximumLength(150).WithMessage("Lead auditor name must not exceed 150 characters.");

        RuleFor(v => v.PlannedStartDate)
            .NotEmpty().WithMessage("Planned start date is required.");

        RuleFor(v => v.DueDate)
            .NotEmpty().WithMessage("Due date is required.")
            .Must((cmd, due) => due.Date >= cmd.PlannedStartDate.Date)
            .WithMessage("Due date must be on or after the planned start date.");

        RuleFor(v => v.Findings)
            .MaximumLength(2000).WithMessage("Findings must not exceed 2000 characters.");
    }
}
