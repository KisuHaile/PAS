using Application.Common.Mappings;
using AutoMapper;

namespace Application.Features.Common.DocumentAttachments.Dtos;

public class DocumentAttachmentDto : IMapFrom<DocumentAttachment>
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string FileName { get; set; } = string.Empty;
    public string FilePath { get; set; } = string.Empty;
    public string ContentType { get; set; } = string.Empty;
    public long FileSize { get; set; }
    public string Category { get; set; } = "Other";
    public string? Description { get; set; }
    public string Classification { get; set; } = "Internal";
    public string Status { get; set; } = "Pending Review";
    public DateTime? ExpiryDate { get; set; }
    public bool IsExpired { get; set; }
    public bool IsExpiringSoon { get; set; }
    public string? Sha256Hash { get; set; }
    public Guid UploadedById { get; set; }
    public string UploadedBy { get; set; } = string.Empty;
    public Guid? VerifiedById { get; set; }
    public string? VerifiedBy { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public string? StatusRemarks { get; set; }
    public Guid RelatedEntityId { get; set; }
    public string RelatedEntityName { get; set; } = string.Empty;
    public string? RelatedEntityReference { get; set; }
    public DateTime UploadedAt { get; set; }
    public string DownloadUrl { get; set; } = string.Empty;
    public string PreviewUrl { get; set; } = string.Empty;

    public void Mapping(Profile profile)
    {
        profile.CreateMap<DocumentAttachment, DocumentAttachmentDto>()
            .ForMember(d => d.UploadedAt, opt => opt.MapFrom(s => s.CreatedAt))
            .ForMember(d => d.UploadedBy, opt => opt.Ignore())
            .ForMember(d => d.VerifiedBy, opt => opt.Ignore())
            .ForMember(d => d.IsExpired, opt => opt.Ignore())
            .ForMember(d => d.IsExpiringSoon, opt => opt.Ignore())
            .ForMember(d => d.DownloadUrl, opt => opt.Ignore())
            .ForMember(d => d.PreviewUrl, opt => opt.Ignore());
    }
}

public class DocumentSummaryDto
{
    public int TotalDocuments { get; set; }
    public int PendingReviewCount { get; set; }
    public int VerifiedCount { get; set; }
    public int ArchivedCount { get; set; }
    public int ExpiringSoonCount { get; set; }
    public int ExpiredCount { get; set; }
}
