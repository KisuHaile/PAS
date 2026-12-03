using System.Security.Cryptography;
using Application.Common.Interfaces;
using Application.Events;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace Application.Features.Common.DocumentAttachments.Commands.UploadDocument;

public class UploadDocumentCommandHandler : IRequestHandler<UploadDocumentCommand, Result<Guid>>
{
    private readonly IApplicationDbContext _context;
    private readonly IFileStorageService _fileStorage;
    private readonly ICurrentUserService _currentUser;
    private readonly IMediator _mediator;
    private readonly IImageAnalysisService _imageAnalysis;

    public UploadDocumentCommandHandler(
        IApplicationDbContext context,
        IFileStorageService fileStorage,
        ICurrentUserService currentUser,
        IMediator mediator,
        IImageAnalysisService imageAnalysis)
    {
        _context = context;
        _fileStorage = fileStorage;
        _currentUser = currentUser;
        _mediator = mediator;
        _imageAnalysis = imageAnalysis;
    }

    public async Task<Result<Guid>> Handle(UploadDocumentCommand request, CancellationToken cancellationToken)
    {
        var entityName = string.IsNullOrWhiteSpace(request.RelatedEntityName)
            ? "General"
            : request.RelatedEntityName.Trim();
        var entityId = request.RelatedEntityId ?? Guid.Empty;

        // Validate related entity exists (skipped for General and ComplianceAudit)
        var entityExists = await ValidateRelatedEntityExists(entityName, entityId, cancellationToken);
        if (!entityExists)
        {
            return Result<Guid>.Failure($"Related entity {entityName} with ID {entityId} not found.");
        }

        byte[] fileBytes;
        using (var memoryStream = new MemoryStream())
        {
            await request.File.CopyToAsync(memoryStream, cancellationToken);
            fileBytes = memoryStream.ToArray();
        }

        if (entityName.Equals("employee", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                var containsPerson = await _imageAnalysis.ContainsPersonAsync(fileBytes, cancellationToken);
                if (!containsPerson)
                {
                    return Result<Guid>.Failure("Employee photo must contain a person.");
                }
            }
            catch (InvalidOperationException)
            {
                return Result<Guid>.Failure("Person detection is not configured.");
            }
        }

        var sha256Hash = Convert.ToHexString(SHA256.HashData(fileBytes)).ToLowerInvariant();
        var folder = $"documents/{entityName}";
        var filePath = await _fileStorage.SaveFileAsync(fileBytes, request.File.FileName, folder, cancellationToken);

        Guid? serviceRequestId = entityName.Equals("ServiceRequest", StringComparison.OrdinalIgnoreCase) && entityId != Guid.Empty
            ? entityId
            : null;

        var classification = NormalizeClassification(request.Classification);
        var uploadedById = _currentUser.UserGuid ?? Guid.Empty;

        var attachment = new DocumentAttachment(
            fileName: request.File.FileName,
            filePath: filePath,
            contentType: string.IsNullOrWhiteSpace(request.File.ContentType) ? "application/octet-stream" : request.File.ContentType,
            relatedEntityId: entityId,
            relatedEntityName: entityName,
            serviceRequestId: serviceRequestId,
            title: request.Title,
            category: request.Category,
            description: request.Description,
            fileSize: fileBytes.LongLength,
            uploadedById: uploadedById,
            classification: classification,
            status: "Pending Review",
            expiryDate: request.ExpiryDate?.ToUniversalTime(),
            sha256Hash: sha256Hash,
            relatedEntityReference: request.RelatedEntityReference);

        _context.DocumentAttachments.Add(attachment);
        await _context.SaveChangesAsync(cancellationToken);

        // Log upload action against DocumentAttachment so Audit Trail tracks every document operation
        var auditTrail = new Domain.Common.AuditTrail(
            uploadedById,
            "UPLOAD_DOCUMENT",
            nameof(DocumentAttachment),
            attachment.Id);
        _context.AuditTrails.Add(auditTrail);
        await _context.SaveChangesAsync(cancellationToken);

        await _mediator.Publish(new EntityCreatedEvent<DocumentAttachment>(attachment, _currentUser.UserGuid), cancellationToken);

        return Result<Guid>.Success(attachment.Id);
    }

    private static string NormalizeClassification(string? classification)
    {
        if (string.Equals(classification, "Public", StringComparison.OrdinalIgnoreCase)) return "Public";
        if (string.Equals(classification, "Confidential", StringComparison.OrdinalIgnoreCase)) return "Confidential";
        return "Internal";
    }

    private async Task<bool> ValidateRelatedEntityExists(string entityName, Guid entityId, CancellationToken cancellationToken)
    {
        return entityName.ToLowerInvariant() switch
        {
            "general" => true,
            "complianceaudit" => true,
            "property" => await _context.Properties.AnyAsync(p => p.Id == entityId && !p.IsDeleted, cancellationToken),
            "disposalrecord" => await _context.DisposalRecords.AnyAsync(d => d.Id == entityId && !d.IsDeleted, cancellationToken),
            "inspectionlog" => await _context.InspectionLogs.AnyAsync(i => i.Id == entityId && !i.IsDeleted, cancellationToken),
            "itemmaster" => await _context.ItemMasters.AnyAsync(i => i.Id == entityId && !i.IsDeleted, cancellationToken),
            "servicerequest" => await _context.ServiceRequests.AnyAsync(s => s.Id == entityId && !s.IsDeleted, cancellationToken),
            "receivingnote" => await _context.ReceivingNotes.AnyAsync(r => r.Id == entityId && !r.IsDeleted, cancellationToken),
            "supplier" => await _context.Suppliers.AnyAsync(s => s.Id == entityId && !s.IsDeleted, cancellationToken),
            "employee" => await _context.Employees.AnyAsync(e => e.Id == entityId && !e.IsDeleted, cancellationToken),
            _ => true
        };
    }
}
