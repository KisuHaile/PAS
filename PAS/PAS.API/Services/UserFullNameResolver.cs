using System.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Persistence.Context;
using Persistence.Identity;

namespace PAS.API.Services;

public static class UserFullNameResolver
{
    public static async Task<Dictionary<string, string>> BuildFullNameLookupAsync(
        UserManager<ApplicationUser> userManager,
        ApplicationDbContext db,
        CancellationToken ct = default)
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        var employees = await db.Employees
            .AsNoTracking()
            .Where(e => !e.IsDeleted && !string.IsNullOrWhiteSpace(e.FullName))
            .Select(e => new { e.Id, e.Email, e.EmployeeCode, e.FullName })
            .ToListAsync(ct);

        var empByEmail = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in employees)
        {
            map[e.Id.ToString()] = e.FullName.Trim();
            if (!string.IsNullOrWhiteSpace(e.Email))
            {
                empByEmail[e.Email.Trim()] = e.FullName.Trim();
            }
        }

        var users = await userManager.Users.AsNoTracking().ToListAsync(ct);
        var aspById = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        foreach (var u in users)
        {
            var resolved = ResolveUserName(u, empByEmail);
            map[u.Id] = resolved;
            aspById[u.Id] = resolved;
            if (!string.IsNullOrWhiteSpace(u.UserName))
            {
                map[u.UserName.Trim()] = resolved;
            }
        }

        // Also bridge legacy [UserLogins] table IDs to AspNetUser/Employee full names if present
        try
        {
            var conn = db.Database.GetDbConnection();
            var shouldClose = conn.State != ConnectionState.Open;
            if (shouldClose) await conn.OpenAsync(ct);

            using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT [Id], [AspNetUserId], [Username], [Email], [FullName] FROM [UserLogins] WHERE [IsDeleted] = 0";
            using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var loginId = reader["Id"]?.ToString()?.Trim();
                var aspId = reader["AspNetUserId"]?.ToString()?.Trim();
                var uname = reader["Username"]?.ToString()?.Trim();
                var email = reader["Email"]?.ToString()?.Trim();
                var fullName = reader["FullName"]?.ToString()?.Trim();

                string? best = null;
                if (!string.IsNullOrWhiteSpace(aspId) && aspById.TryGetValue(aspId, out var fromAsp))
                    best = fromAsp;
                else if (!string.IsNullOrWhiteSpace(email) && empByEmail.TryGetValue(email, out var fromEmp))
                    best = fromEmp;
                else if (!string.IsNullOrWhiteSpace(fullName))
                    best = fullName;
                else if (!string.IsNullOrWhiteSpace(uname) && map.TryGetValue(uname, out var fromUname))
                    best = fromUname;
                else if (!string.IsNullOrWhiteSpace(uname))
                    best = uname;

                if (!string.IsNullOrWhiteSpace(loginId) && !string.IsNullOrWhiteSpace(best))
                {
                    map[loginId] = best;
                }
            }

            if (shouldClose) await conn.CloseAsync();
        }
        catch
        {
            // Ignore if legacy [UserLogins] table does not exist in current schema
        }

        return map;
    }

    public static string ResolveUserName(ApplicationUser user, IReadOnlyDictionary<string, string> empByEmail)
    {
        var full = user.FullName?.Trim() ?? string.Empty;
        var uname = user.UserName?.Trim() ?? string.Empty;
        var email = user.Email?.Trim() ?? string.Empty;

        // If employee directory has a fuller display name than username (e.g. "Hayda w/yohannes" vs "Hayda"), prefer it
        if (!string.IsNullOrWhiteSpace(email) && empByEmail.TryGetValue(email, out var empName))
        {
            if (string.IsNullOrWhiteSpace(full) ||
                string.Equals(full, uname, StringComparison.OrdinalIgnoreCase) ||
                empName.Length > full.Length)
            {
                return empName;
            }
        }

        if (!string.IsNullOrWhiteSpace(full))
            return full;

        return !string.IsNullOrWhiteSpace(uname) ? uname : "Inspector";
    }
}
