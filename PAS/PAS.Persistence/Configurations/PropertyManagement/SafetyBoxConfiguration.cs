using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Domain.PropertyManagement;

namespace Persistence.Configurations.PropertyManagement
{
    public class SafetyBoxConfiguration : IEntityTypeConfiguration<SafetyBox>
    {
        public void Configure(EntityTypeBuilder<SafetyBox> builder)
        {
            builder.ToTable("SafetyBoxes");

            builder.Property(s => s.BoxNumber)
                .IsRequired()
                .HasMaxLength(50);

            builder.Property(s => s.TotalShelves)
                .IsRequired()
                .HasDefaultValue(1);

            builder.Property(s => s.Description)
                .HasMaxLength(500);

            builder.Property(s => s.KeyCardRequired)
                .IsRequired()
                .HasDefaultValue(false);

            builder.Property(s => s.BiometricAccess)
                .IsRequired()
                .HasDefaultValue(false);

            builder.Property(s => s.CctvMonitored)
                .IsRequired()
                .HasDefaultValue(false);

            builder.Property(s => s.Access247)
                .IsRequired()
                .HasDefaultValue(false);

            builder.Property(s => s.AccessCode)
                .HasMaxLength(100);

            builder.HasOne(s => s.Location)
                .WithMany(l => l.SafetyBoxes)
                .HasForeignKey(s => s.LocationId)
                .OnDelete(DeleteBehavior.Restrict);

            builder.HasMany(s => s.Shelves)
                .WithOne()
                .HasForeignKey(s => s.SafetyBoxId)
                .OnDelete(DeleteBehavior.Cascade);

            builder.HasIndex(s => s.BoxNumber).IsUnique();
        }
    }
}