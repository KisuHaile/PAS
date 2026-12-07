using Application.Features.Reports.PropertyValuationReport.Dtos;
using MediatR;

namespace Application.Features.Reports.PropertyValuationReport;

public class PropertyIssuanceReportQueryHandler : IRequestHandler<PropertyIssuanceReportQuery, Result<PropertyIssuanceReportDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;
    private readonly IDateTimeService _dateTime;

    public PropertyIssuanceReportQueryHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser,
        IDateTimeService dateTime)
    {
        _context = context;
        _currentUser = currentUser;
        _dateTime = dateTime;
    }

    public async Task<Result<PropertyIssuanceReportDto>> Handle(PropertyIssuanceReportQuery request, CancellationToken cancellationToken)
    {
        var vouchers = await _context.StoreIssueVouchers
            .Include(v => v.ServiceRequest)
                .ThenInclude(sr => sr!.Details)
            .Where(v => !v.IsDeleted && v.IssueDate >= request.FromDate && v.IssueDate <= request.ToDate)
            .OrderByDescending(v => v.IssueDate)
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        var employees = await _context.Employees
            .Where(e => !e.IsDeleted)
            .Select(e => new { e.Id, e.FullName, e.Department })
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        var empLookup = employees.ToDictionary(e => e.Id);

        if (request.EmployeeId.HasValue)
        {
            vouchers = vouchers
                .Where(v => v.ServiceRequest?.RequesterId == request.EmployeeId.Value || v.IssuedById == request.EmployeeId.Value)
                .ToList();
        }

        var items = vouchers.Select(v =>
        {
            var reqId = v.ServiceRequest?.RequesterId ?? Guid.Empty;
            empLookup.TryGetValue(reqId, out var reqEmp);
            empLookup.TryGetValue(v.IssuedById, out var issuerEmp);
            var dept = string.IsNullOrWhiteSpace(reqEmp?.Department) ? "General" : reqEmp.Department;

            return new PropertyIssuanceItemDto
            {
                VoucherId = v.Id,
                SIVNumber = v.SIVNumber,
                IssueDate = v.IssueDate,
                IssuedBy = issuerEmp?.FullName ?? "Storekeeper",
                RecipientName = !string.IsNullOrWhiteSpace(v.RecipientName) ? v.RecipientName! : (reqEmp?.FullName ?? "—"),
                Department = dept,
                Status = v.Status
            };
        }).ToList();

        if (!string.IsNullOrWhiteSpace(request.Department))
        {
            items = items
                .Where(i => string.Equals(i.Department, request.Department, StringComparison.OrdinalIgnoreCase))
                .ToList();
        }

        var totalIssuedItems = vouchers.Sum(v => v.ServiceRequest?.Details?.Sum(d => d.IssuedQty) ?? 0);

        var dto = new PropertyIssuanceReportDto
        {
            GeneratedAt = _dateTime.UtcNow,
            GeneratedBy = _currentUser.UserName ?? "System",
            FromDate = request.FromDate,
            ToDate = request.ToDate,
            TotalVouchers = items.Count,
            TotalIssuedItems = totalIssuedItems,
            Items = items
        };

        return Result<PropertyIssuanceReportDto>.Success(dto);
    }
}
