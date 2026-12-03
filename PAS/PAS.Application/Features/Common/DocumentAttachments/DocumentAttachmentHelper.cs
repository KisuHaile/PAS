using Application.Features.Common.DocumentAttachments.Dtos;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;

namespace Application.Features.Common.DocumentAttachments;

internal static class DocumentAttachmentHelper
{
    public const int ExpiringSoonThresholdDays = 30;

    public static async Task EnrichDtosAsync(
        IReadOnlyCollection<DocumentAttachmentDto> dtos,
        UserManager<ApplicationUser> userManager,
        CancellationToken cancellationToken)
    {
        if (dtos.Count == 0)
        {
            return;
        }

        var userGuids = dtos
            .Select(d => d.UploadedById)
            .Concat(dtos.Where(d => d.VerifiedById.HasValue).Select(d => d.VerifiedById!.Value))
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToList();

        var userMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        if (userGuids.Count > 0)
        {
            var userIds = userGuids.Select(id => id.ToString()).ToList();
            var users = await userManager.Users
                .Where(u => userIds.Contains(u.Id))
                .Select(u => new { u.Id, u.FullName, u.UserName })
                .ToListAsync(cancellationToken);

            userMap = users.ToDictionary(
                u => u.Id,
                u => !string.IsNullOrWhiteSpace(u.FullName)
                    ? u.FullName
                    : (!string.IsNullOrWhiteSpace(u.UserName) ? u.UserName : "System"),
                StringComparer.OrdinalIgnoreCase);
        }

        var now = DateTime.UtcNow;
        var soonCutoff = now.AddDays(ExpiringSoonThresholdDays);

        foreach (var dto in dtos)
        {
            if (dto.UploadedById == Guid.Empty)
            {
                dto.UploadedBy = "System";
            }
            else if (userMap.TryGetValue(dto.UploadedById.ToString(), out var uploaderName))
            {
                dto.UploadedBy = uploaderName;
            }
            else
            {
                dto.UploadedBy = "Unknown User";
            }

            if (dto.VerifiedById.HasValue && dto.VerifiedById.Value != Guid.Empty)
            {
                dto.VerifiedBy = userMap.TryGetValue(dto.VerifiedById.Value.ToString(), out var verifierName)
                    ? verifierName
                    : "Unknown User";
            }

            var isArchived = string.Equals(dto.Status, "Archived", StringComparison.OrdinalIgnoreCase);
            if (dto.ExpiryDate.HasValue && !isArchived)
            {
                dto.IsExpired = dto.ExpiryDate.Value < now;
                dto.IsExpiringSoon = !dto.IsExpired && dto.ExpiryDate.Value <= soonCutoff;
            }
            else
            {
                dto.IsExpired = false;
                dto.IsExpiringSoon = false;
            }

            dto.DownloadUrl = $"/api/Documents/{dto.Id}/download";
            dto.PreviewUrl = $"/api/Documents/{dto.Id}/download?inline=true";
        }
    }
}
