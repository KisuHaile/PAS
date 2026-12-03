using Application.Common.Models;
using FluentValidation;
using Microsoft.Extensions.Options;

namespace Application.Features.Common.DocumentAttachments.Commands.UploadDocument;

public class UploadDocumentCommandValidator : AbstractValidator<UploadDocumentCommand>
{
    private static readonly string[] DefaultAllowedExtensions =
    {
        ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".jpg", ".jpeg", ".png", ".txt", ".csv"
    };

    private static readonly string[] ImageExtensions = { ".jpg", ".jpeg", ".png" };

    private static readonly string[] AllowedClassifications = { "Public", "Internal", "Confidential" };

    public UploadDocumentCommandValidator(IOptions<FileStorageSettings> fileStorageOptions)
    {
        var settings = fileStorageOptions.Value ?? new FileStorageSettings();
        var maxFileSize = settings.MaxFileSizeBytes > 0 ? settings.MaxFileSizeBytes : 10 * 1024 * 1024;
        var allowedExtensions = settings.AllowedExtensions is { Count: > 0 }
            ? settings.AllowedExtensions
                .Select(ext => ext.StartsWith('.') ? ext.ToLowerInvariant() : $".{ext.ToLowerInvariant()}")
                .Distinct()
                .ToArray()
            : DefaultAllowedExtensions;

        RuleFor(v => v.File)
            .NotNull().WithMessage("File is required.");

        When(v => v.File != null, () =>
        {
            RuleFor(v => v.File.Length)
                .GreaterThan(0).WithMessage("Uploaded file cannot be empty.")
                .LessThanOrEqualTo(maxFileSize)
                .WithMessage($"File size must not exceed {maxFileSize / 1024 / 1024}MB.");

            RuleFor(v => v.File.FileName)
                .Must(fileName => allowedExtensions.Contains(Path.GetExtension(fileName).ToLowerInvariant()))
                .WithMessage($"File type not allowed. Allowed types: {string.Join(", ", allowedExtensions)}");
        });

        RuleFor(v => v.RelatedEntityName)
            .NotEmpty().WithMessage("Related entity name is required.")
            .MaximumLength(100).WithMessage("Related entity name must not exceed 100 characters.");

        When(v => !IsGeneral(v.RelatedEntityName) && !IsComplianceAudit(v.RelatedEntityName), () =>
        {
            RuleFor(v => v.RelatedEntityId)
                .Must(id => id.HasValue && id.Value != Guid.Empty)
                .WithMessage("Related entity ID is required for the selected module.");
        });

        When(v => IsComplianceAudit(v.RelatedEntityName), () =>
        {
            RuleFor(v => v)
                .Must(v => !string.IsNullOrWhiteSpace(v.RelatedEntityReference) || (v.RelatedEntityId.HasValue && v.RelatedEntityId.Value != Guid.Empty))
                .WithMessage("An audit reference ID is required when linking to ComplianceAudit.");
        });

        RuleFor(v => v.Title)
            .MaximumLength(255).WithMessage("Title must not exceed 255 characters.");

        RuleFor(v => v.Category)
            .MaximumLength(100).WithMessage("Category must not exceed 100 characters.");

        RuleFor(v => v.Description)
            .MaximumLength(1000).WithMessage("Description must not exceed 1000 characters.");

        RuleFor(v => v.RelatedEntityReference)
            .MaximumLength(100).WithMessage("Reference ID must not exceed 100 characters.");

        RuleFor(v => v.Classification)
            .Must(c => string.IsNullOrWhiteSpace(c) || AllowedClassifications.Contains(c, StringComparer.OrdinalIgnoreCase))
            .WithMessage($"Classification must be one of: {string.Join(", ", AllowedClassifications)}.");

        When(v => v.File != null && string.Equals(v.RelatedEntityName, "employee", StringComparison.OrdinalIgnoreCase), () =>
        {
            RuleFor(v => v.File.FileName)
                .Must(fileName => ImageExtensions.Contains(Path.GetExtension(fileName).ToLowerInvariant()))
                .WithMessage($"Employee photo must be an image: {string.Join(", ", ImageExtensions)}");

            RuleFor(v => v.File.ContentType)
                .Must(contentType => contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
                .WithMessage("Employee photo must be an image file.");
        });
    }

    private static bool IsGeneral(string? entityName)
        => string.Equals(entityName?.Trim(), "General", StringComparison.OrdinalIgnoreCase);

    private static bool IsComplianceAudit(string? entityName)
        => string.Equals(entityName?.Trim(), "ComplianceAudit", StringComparison.OrdinalIgnoreCase);
}
