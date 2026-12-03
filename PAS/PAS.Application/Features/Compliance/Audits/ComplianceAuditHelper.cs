using Application.Features.Compliance.Audits.Dtos;
using Microsoft.AspNetCore.Identity;
using Persistence.Identity;

namespace Application.Features.Compliance.Audits;

internal static class ComplianceAuditHelper
{
    public static bool ComputeIsOverdue(string status, DateTime dueDate)
    {
        return !string.Equals(status, ComplianceAudit.StatusCompleted, StringComparison.OrdinalIgnoreCase)
               && dueDate.Date < DateTime.UtcNow.Date;
    }

    public static DateTime NormalizeUtcDate(DateTime date)
    {
        return DateTime.SpecifyKind(date.Date, DateTimeKind.Utc);
    }

    public static async Task<Dictionary<string, string>> ResolveUserNamesAsync(
        IEnumerable<Guid> userGuids,
        UserManager<ApplicationUser> userManager,
        CancellationToken cancellationToken)
    {
        var distinctGuids = userGuids.Where(id => id != Guid.Empty).Distinct().ToList();
        if (distinctGuids.Count == 0)
        {
            return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        }

        var userIds = distinctGuids.Select(id => id.ToString()).ToList();
        var users = await userManager.Users
            .Where(u => userIds.Contains(u.Id))
            .Select(u => new { u.Id, u.FullName, u.UserName })
            .ToListAsync(cancellationToken);

        return users.ToDictionary(
            u => u.Id,
            u => !string.IsNullOrWhiteSpace(u.FullName)
                ? u.FullName
                : (!string.IsNullOrWhiteSpace(u.UserName) ? u.UserName : "System"),
            StringComparer.OrdinalIgnoreCase);
    }

    public static void ApplyEnrichment(
        ComplianceAuditDto dto,
        IReadOnlyDictionary<string, string> userMap)
    {
        dto.IsOverdue = ComputeIsOverdue(dto.Status, dto.DueDate);
        if (dto.CreatedById == Guid.Empty)
        {
            dto.CreatedByName = "System";
        }
        else if (userMap.TryGetValue(dto.CreatedById.ToString(), out var name))
        {
            dto.CreatedByName = name;
        }
        else
        {
            dto.CreatedByName = "Unknown";
        }
    }
}
