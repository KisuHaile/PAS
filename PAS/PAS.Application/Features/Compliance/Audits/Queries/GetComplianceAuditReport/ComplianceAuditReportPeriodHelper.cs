using System.Globalization;

namespace Application.Features.Compliance.Audits.Queries.GetComplianceAuditReport;

internal static class ComplianceAuditReportPeriodHelper
{
    public static readonly TimeSpan EatOffset = TimeSpan.FromHours(3);

    public sealed record ResolvedPeriod(
        string PeriodKey,
        string PeriodLabel,
        DateOnly FromEatDate,
        DateOnly ToEatDate,
        DateTime UtcStartInclusive,
        DateTime UtcEndExclusive);

    public static Result<ResolvedPeriod> Resolve(
        string? period,
        string? fromDate,
        string? toDate,
        DateTime? utcNowOverride = null)
    {
        var utcNow = utcNowOverride ?? DateTime.UtcNow;
        var eatToday = DateOnly.FromDateTime(utcNow + EatOffset);
        var normalized = string.IsNullOrWhiteSpace(period)
            ? "this_month"
            : period.Trim().ToLowerInvariant().Replace('-', '_').Replace(' ', '_');

        DateOnly fromEat;
        DateOnly toEat;
        string periodKey;
        string periodLabel;

        switch (normalized)
        {
            case "this_month":
                periodKey = "this_month";
                periodLabel = "This Month";
                fromEat = new DateOnly(eatToday.Year, eatToday.Month, 1);
                toEat = new DateOnly(eatToday.Year, eatToday.Month, DateTime.DaysInMonth(eatToday.Year, eatToday.Month));
                break;

            case "last_month":
                periodKey = "last_month";
                periodLabel = "Last Month";
                var firstOfThisMonth = new DateOnly(eatToday.Year, eatToday.Month, 1);
                var lastOfPrevMonth = firstOfThisMonth.AddDays(-1);
                fromEat = new DateOnly(lastOfPrevMonth.Year, lastOfPrevMonth.Month, 1);
                toEat = lastOfPrevMonth;
                break;

            case "this_quarter":
                periodKey = "this_quarter";
                periodLabel = "This Quarter";
                var quarterStartMonth = ((eatToday.Month - 1) / 3) * 3 + 1;
                var quarterEndMonth = quarterStartMonth + 2;
                fromEat = new DateOnly(eatToday.Year, quarterStartMonth, 1);
                toEat = new DateOnly(eatToday.Year, quarterEndMonth, DateTime.DaysInMonth(eatToday.Year, quarterEndMonth));
                break;

            case "this_year":
                periodKey = "this_year";
                periodLabel = "This Year";
                fromEat = new DateOnly(eatToday.Year, 1, 1);
                toEat = new DateOnly(eatToday.Year, 12, 31);
                break;

            case "custom":
            case "custom_range":
                periodKey = "custom";
                periodLabel = "Custom Range";
                if (string.IsNullOrWhiteSpace(fromDate) || string.IsNullOrWhiteSpace(toDate))
                {
                    return Result<ResolvedPeriod>.Failure("Both From and To dates are required for a custom range.");
                }

                if (!DateOnly.TryParseExact(fromDate.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out fromEat))
                {
                    return Result<ResolvedPeriod>.Failure("Invalid From date format. Expected YYYY-MM-DD.");
                }

                if (!DateOnly.TryParseExact(toDate.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out toEat))
                {
                    return Result<ResolvedPeriod>.Failure("Invalid To date format. Expected YYYY-MM-DD.");
                }

                if (fromEat > toEat)
                {
                    return Result<ResolvedPeriod>.Failure("From date must be on or before To date.");
                }
                break;

            default:
                return Result<ResolvedPeriod>.Failure("Invalid period. Allowed values: this_month, last_month, this_quarter, this_year, custom.");
        }

        // Convert EAT (UTC+3) day boundaries to half-open UTC interval [UtcStartInclusive, UtcEndExclusive).
        var utcStart = DateTime.SpecifyKind(fromEat.ToDateTime(TimeOnly.MinValue) - EatOffset, DateTimeKind.Utc);
        var utcEndExclusive = DateTime.SpecifyKind(toEat.AddDays(1).ToDateTime(TimeOnly.MinValue) - EatOffset, DateTimeKind.Utc);

        return Result<ResolvedPeriod>.Success(new ResolvedPeriod(
            periodKey,
            periodLabel,
            fromEat,
            toEat,
            utcStart,
            utcEndExclusive));
    }

    public static IQueryable<ComplianceAudit> BuildMatchingAuditsQuery(
        IApplicationDbContext context,
        ResolvedPeriod resolved)
    {
        var utcStart = resolved.UtcStartInclusive;
        var utcEndExclusive = resolved.UtcEndExclusive;

        return context.ComplianceAudits
            .AsNoTracking()
            .Where(a => !a.IsDeleted)
            .Where(a =>
                (a.Status == ComplianceAudit.StatusCompleted
                    && a.CompletedDate.HasValue
                    && a.CompletedDate.Value >= utcStart
                    && a.CompletedDate.Value < utcEndExclusive)
                ||
                ((a.Status == ComplianceAudit.StatusPlanned || a.Status == ComplianceAudit.StatusInProgress)
                    && (a.PlannedStartDate != DateTime.MinValue ? a.PlannedStartDate : a.CreatedAt) >= utcStart
                    && (a.PlannedStartDate != DateTime.MinValue ? a.PlannedStartDate : a.CreatedAt) < utcEndExclusive));
    }

    public static List<(int Year, int Month, string MonthKey, string MonthLabel)> EnumerateMonths(
        DateOnly fromEat,
        DateOnly toEat)
    {
        var months = new List<(int Year, int Month, string MonthKey, string MonthLabel)>();
        var cursor = new DateOnly(fromEat.Year, fromEat.Month, 1);
        var endMonth = new DateOnly(toEat.Year, toEat.Month, 1);

        while (cursor <= endMonth)
        {
            var monthKey = cursor.ToString("yyyy-MM", CultureInfo.InvariantCulture);
            var monthLabel = cursor.ToString("MMM yyyy", CultureInfo.InvariantCulture);
            months.Add((cursor.Year, cursor.Month, monthKey, monthLabel));
            cursor = cursor.AddMonths(1);
        }

        return months;
    }

    public static (int Year, int Month) ToEatYearMonth(DateTime utcDateTime)
    {
        var utc = DateTime.SpecifyKind(utcDateTime, DateTimeKind.Utc);
        var eat = utc + EatOffset;
        return (eat.Year, eat.Month);
    }
}
