using System;
using Domain.Requisition;

namespace Domain.Common
{
    public class DocumentAttachment : BaseEntity
    {
        public string Title { get; private set; } = string.Empty;

        public string FileName { get; private set; } = string.Empty;

        public string FilePath { get; private set; } = string.Empty;

        public string ContentType { get; private set; } = string.Empty;

        public long FileSize { get; private set; }

        public string Category { get; private set; } = "Other";

        public string? Description { get; private set; }

        public string Classification { get; private set; } = "Internal";

        public string Status { get; private set; } = "Pending Review";

        public DateTime? ExpiryDate { get; private set; }

        public string? Sha256Hash { get; private set; }

        public Guid UploadedById { get; private set; }

        public Guid? VerifiedById { get; private set; }

        public DateTime? VerifiedAt { get; private set; }

        public string? StatusRemarks { get; private set; }

        public Guid RelatedEntityId { get; private set; }

        public string RelatedEntityName { get; private set; } = string.Empty;

        public string? RelatedEntityReference { get; private set; }

        public Guid? ServiceRequestId { get; private set; }

        public ServiceRequest? ServiceRequest { get; private set; }

        private DocumentAttachment()
        {
        }

        public DocumentAttachment(
            string fileName,
            string filePath,
            string contentType,
            Guid relatedEntityId,
            string relatedEntityName,
            Guid? serviceRequestId = null,
            string? title = null,
            string? category = null,
            string? description = null,
            long fileSize = 0,
            Guid? uploadedById = null,
            string? classification = null,
            string? status = null,
            DateTime? expiryDate = null,
            string? sha256Hash = null,
            string? relatedEntityReference = null)
        {
            Title = string.IsNullOrWhiteSpace(title) ? fileName : title.Trim();
            FileName = fileName;
            FilePath = filePath;
            ContentType = contentType;
            FileSize = fileSize;
            Category = string.IsNullOrWhiteSpace(category) ? "Other" : category.Trim();
            Description = string.IsNullOrWhiteSpace(description) ? null : description.Trim();
            Classification = string.IsNullOrWhiteSpace(classification) ? "Internal" : classification.Trim();
            Status = string.IsNullOrWhiteSpace(status) ? "Pending Review" : status.Trim();
            ExpiryDate = expiryDate;
            Sha256Hash = sha256Hash;
            UploadedById = uploadedById ?? Guid.Empty;
            RelatedEntityId = relatedEntityId;
            RelatedEntityName = relatedEntityName;
            RelatedEntityReference = string.IsNullOrWhiteSpace(relatedEntityReference) ? null : relatedEntityReference.Trim();
            ServiceRequestId = serviceRequestId;
        }

        public void UpdateStatus(string status, Guid actedById, string? remarks = null)
        {
            Status = status;
            StatusRemarks = string.IsNullOrWhiteSpace(remarks) ? null : remarks.Trim();
            if (string.Equals(status, "Verified", StringComparison.OrdinalIgnoreCase))
            {
                VerifiedById = actedById;
                VerifiedAt = DateTime.UtcNow;
            }
            MarkUpdated();
        }
    }
}