using Domain.Compliance;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Persistence.Configurations.Compliance
{
    public class ComplianceAuditConfiguration : IEntityTypeConfiguration<ComplianceAudit>
    {
        public void Configure(EntityTypeBuilder<ComplianceAudit> builder)
        {
            builder.ToTable("ComplianceAudits");

            builder.Property(a => a.Reference)
                .IsRequired()
                .HasMaxLength(50);

            builder.Property(a => a.Title)
                .IsRequired()
                .HasMaxLength(200);

            builder.Property(a => a.Scope)
                .IsRequired()
                .HasMaxLength(200);

            builder.Property(a => a.Status)
                .IsRequired()
                .HasMaxLength(30)
                .HasDefaultValue(ComplianceAudit.StatusPlanned);

            builder.Property(a => a.LeadAuditorName)
                .IsRequired()
                .HasMaxLength(150);

            builder.Property(a => a.PlannedStartDate)
                .IsRequired();

            builder.Property(a => a.DueDate)
                .IsRequired();

            builder.Property(a => a.Findings)
                .HasMaxLength(2000);

            builder.Property(a => a.CreatedById)
                .IsRequired();

            builder.HasIndex(a => a.Reference)
                .IsUnique()
                .HasFilter("[IsDeleted] = 0");

            builder.HasIndex(a => a.Status);
            builder.HasIndex(a => a.DueDate);
            builder.HasIndex(a => a.CreatedAt);
        }
    }
}
