using FluentValidation;

namespace Application.Features.Common.DocumentAttachments.Commands.UpdateDocumentStatus;

public class UpdateDocumentStatusCommandValidator : AbstractValidator<UpdateDocumentStatusCommand>
{
    private static readonly string[] AllowedStatuses = { "Pending Review", "Verified", "Archived" };

    public UpdateDocumentStatusCommandValidator()
    {
        RuleFor(v => v.Id)
            .NotEmpty().WithMessage("Document ID is required.");

        RuleFor(v => v.Status)
            .NotEmpty().WithMessage("Status is required.")
            .Must(s => AllowedStatuses.Contains(s.Trim(), StringComparer.OrdinalIgnoreCase))
            .WithMessage($"Status must be one of: {string.Join(", ", AllowedStatuses)}.");

        RuleFor(v => v.Remarks)
            .MaximumLength(500).WithMessage("Remarks must not exceed 500 characters.");
    }
}
