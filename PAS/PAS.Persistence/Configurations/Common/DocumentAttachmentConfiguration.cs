using Domain.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Persistence.Configurations.Common
{
    public class DocumentAttachmentConfiguration : IEntityTypeConfiguration<DocumentAttachment>
    {
        public void Configure(EntityTypeBuilder<DocumentAttachment> builder)
        {
            builder.ToTable("DocumentAttachments");

            builder.Property(d => d.Title)
                .IsRequired()
                .HasMaxLength(255)
                .HasDefaultValue(string.Empty);

            builder.Property(d => d.FileName)
                .IsRequired()
                .HasMaxLength(255);

            builder.Property(d => d.FilePath)
                .IsRequired()
                .HasMaxLength(1000);

            builder.Property(d => d.ContentType)
                .IsRequired()
                .HasMaxLength(100);

            builder.Property(d => d.Category)
                .IsRequired()
                .HasMaxLength(100)
                .HasDefaultValue("Other");

            builder.Property(d => d.Description)
                .HasMaxLength(1000);

            builder.Property(d => d.Classification)
                .IsRequired()
                .HasMaxLength(50)
                .HasDefaultValue("Internal");

            builder.Property(d => d.Status)
                .IsRequired()
                .HasMaxLength(50)
                .HasDefaultValue("Pending Review");

            builder.Property(d => d.Sha256Hash)
                .HasMaxLength(64);

            builder.Property(d => d.StatusRemarks)
                .HasMaxLength(500);

            builder.Property(d => d.RelatedEntityName)
                .IsRequired()
                .HasMaxLength(100);

            builder.Property(d => d.RelatedEntityReference)
                .HasMaxLength(100);

            builder.HasOne(d => d.ServiceRequest)
                .WithMany()
                .HasForeignKey(d => d.ServiceRequestId)
                .OnDelete(DeleteBehavior.Restrict);

            builder.HasIndex(d => new { d.RelatedEntityId, d.RelatedEntityName });
            builder.HasIndex(d => d.FileName);
            builder.HasIndex(d => d.ServiceRequestId);
            builder.HasIndex(d => d.Category);
            builder.HasIndex(d => d.Status);
            builder.HasIndex(d => d.ExpiryDate);
        }
    }
}