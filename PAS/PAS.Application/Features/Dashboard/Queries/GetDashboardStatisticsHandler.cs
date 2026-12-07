using Application.Features.Dashboard.Dtos;
using MediatR;
using Microsoft.Extensions.Logging;

namespace Application.Features.Dashboard.Queries;

public class GetDashboardStatisticsHandler : IRequestHandler<GetDashboardStatisticsQuery, Result<DashboardDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;
    private readonly ILogger<GetDashboardStatisticsHandler> _logger;

    public GetDashboardStatisticsHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser,
        ILogger<GetDashboardStatisticsHandler> logger)
    {
        _context = context;
        _currentUser = currentUser;
        _logger = logger;
    }

    public async Task<Result<DashboardDto>> Handle(GetDashboardStatisticsQuery request, CancellationToken cancellationToken)
    {
        try
        {
            var dashboard = new DashboardDto();

            // Execute queries sequentially on the scoped DbContext (EF Core DbContext is not thread-safe for concurrent queries)
            await GetSummaryStatistics(dashboard, cancellationToken);
            await GetRequisitionStatistics(dashboard, cancellationToken);
            await GetReceivingStatistics(dashboard, cancellationToken);
            await GetStockStatistics(dashboard, cancellationToken);
            await GetPropertyStatistics(dashboard, cancellationToken);
            await GetRecentActivities(dashboard, cancellationToken);
            await GetLowStockAlerts(dashboard, cancellationToken);
            await GetPendingTasks(dashboard, cancellationToken);
            await GetChartData(dashboard, cancellationToken);

            // Add quick actions based on user permissions
            AddQuickActions(dashboard);

            return Result<DashboardDto>.Success(dashboard);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error generating dashboard statistics");
            return Result<DashboardDto>.Failure("An error occurred while generating dashboard statistics.");
        }
    }

    private async Task GetSummaryStatistics(DashboardDto dashboard, CancellationToken cancellationToken)
    {
        dashboard.TotalProperties = await _context.Properties
            .CountAsync(p => !p.IsDeleted, cancellationToken);

        dashboard.TotalLocations = await _context.PropertyLocations
            .CountAsync(l => !l.IsDeleted, cancellationToken);

        dashboard.TotalSafetyBoxes = await _context.SafetyBoxes
            .CountAsync(s => !s.IsDeleted, cancellationToken);

        dashboard.TotalItems = await _context.ItemMasters
            .CountAsync(i => !i.IsDeleted, cancellationToken);

        dashboard.TotalSuppliers = await _context.Suppliers
            .CountAsync(s => !s.IsDeleted, cancellationToken);

        dashboard.TotalEmployees = await _context.Employees
            .CountAsync(e => !e.IsDeleted, cancellationToken);
    }

    private async Task GetRequisitionStatistics(DashboardDto dashboard, CancellationToken cancellationToken)
    {
        dashboard.PendingRequisitions = await _context.ServiceRequests
            .CountAsync(sr => !sr.IsDeleted && sr.Status == "Pending", cancellationToken);

        dashboard.ApprovedRequisitions = await _context.ServiceRequests
            .CountAsync(sr => !sr.IsDeleted && sr.Status == "Approved", cancellationToken);

        dashboard.IssuedRequisitions = await _context.ServiceRequests
            .CountAsync(sr => !sr.IsDeleted && sr.Status == "Issued", cancellationToken);

        dashboard.CompletedRequisitions = await _context.ServiceRequests
            .CountAsync(sr => !sr.IsDeleted && sr.Status == "Completed", cancellationToken);

        dashboard.RejectedRequisitions = await _context.ServiceRequests
            .CountAsync(sr => !sr.IsDeleted && sr.Status == "Rejected", cancellationToken);

        // Chart data for requisitions by status
        dashboard.RequisitionsByStatus = new List<ChartDataDto>
        {
            new() { Label = "Pending", Value = dashboard.PendingRequisitions, Color = "#FFC107" },
            new() { Label = "Approved", Value = dashboard.ApprovedRequisitions, Color = "#17A2B8" },
            new() { Label = "Issued", Value = dashboard.IssuedRequisitions, Color = "#007BFF" },
            new() { Label = "Completed", Value = dashboard.CompletedRequisitions, Color = "#28A745" },
            new() { Label = "Rejected", Value = dashboard.RejectedRequisitions, Color = "#DC3545" }
        };

        // Monthly requisition trend (last 6 months from actual ServiceRequests)
        var sixMonthsAgo = new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1).AddMonths(-5);
        var allRequests = await _context.ServiceRequests
            .Where(sr => !sr.IsDeleted && sr.RequestDate >= sixMonthsAgo)
            .Select(sr => new { sr.RequestDate, sr.Status, sr.RequesterId })
            .ToListAsync(cancellationToken);

        if (allRequests.Count > 0)
        {
            dashboard.MonthlyRequisitions = Enumerable.Range(0, 6)
                .Select(i => sixMonthsAgo.AddMonths(i))
                .Select(monthStart =>
                {
                    var monthReqs = allRequests.Where(r => r.RequestDate.Year == monthStart.Year && r.RequestDate.Month == monthStart.Month).ToList();
                    return new MonthlyRequisitionTrendDto
                    {
                        Month = monthStart.ToString("MMM"),
                        Requests = monthReqs.Count,
                        Approved = monthReqs.Count(r => r.Status == "Approved" || r.Status == "Issued" || r.Status == "Completed"),
                        Completed = monthReqs.Count(r => r.Status == "Completed" || r.Status == "Issued")
                    };
                })
                .ToList();
        }

        // Department activity from actual ServiceRequests joined with Employees
        var allSrRequesterIds = await _context.ServiceRequests
            .Where(sr => !sr.IsDeleted)
            .Select(sr => sr.RequesterId)
            .ToListAsync(cancellationToken);

        if (allSrRequesterIds.Count > 0)
        {
            var employees = await _context.Employees
                .Where(e => !e.IsDeleted)
                .Select(e => new { e.Id, e.Department })
                .ToListAsync(cancellationToken);
            var deptLookup = employees.ToDictionary(e => e.Id, e => string.IsNullOrWhiteSpace(e.Department) ? "General" : e.Department);
            var totalSr = allSrRequesterIds.Count;
            dashboard.DepartmentActivity = allSrRequesterIds
                .GroupBy(id => deptLookup.TryGetValue(id, out var dept) ? dept : "General")
                .Select(g => new DepartmentActivityDto
                {
                    Department = g.Key,
                    Requests = g.Count(),
                    Pct = (int)Math.Round((double)g.Count() / totalSr * 100)
                })
                .OrderByDescending(d => d.Requests)
                .ToList();
        }

        // Top requested items from actual SR_Details
        var srDetails = await _context.SR_Details
            .Include(d => d.Item)
                .ThenInclude(i => i!.Category)
            .Where(d => !d.IsDeleted && d.Item != null)
            .ToListAsync(cancellationToken);

        if (srDetails.Count > 0)
        {
            dashboard.TopRequestedItems = srDetails
                .GroupBy(d => new
                {
                    d.ItemId,
                    Name = d.Item?.ItemName ?? "Unknown",
                    Category = d.Item?.Category?.Name ?? "Uncategorized"
                })
                .Select(g => new TopRequestedItemDto
                {
                    ItemId = g.Key.ItemId,
                    Name = g.Key.Name,
                    Category = g.Key.Category,
                    Quantity = g.Sum(x => x.RequestedQty),
                    Requests = g.Select(x => x.SRId).Distinct().Count()
                })
                .OrderByDescending(x => x.Requests)
                .ThenByDescending(x => x.Quantity)
                .Take(6)
                .ToList();
        }
    }

    private async Task GetReceivingStatistics(DashboardDto dashboard, CancellationToken cancellationToken)
    {
        dashboard.PendingInspections = await _context.ReceivingNotes
            .CountAsync(r => !r.IsDeleted && r.InspectionLog == null && (r.Status == "PendingInspection" || r.Status == "Under Review" || r.Status == "Pending"), cancellationToken);

        dashboard.ApprovedReceiving = await _context.ReceivingNotes
            .CountAsync(r => !r.IsDeleted && (r.InspectionLog != null || r.Status == "Approved" || r.Status == "Passed" || r.Status == "Received"), cancellationToken);

        dashboard.RejectedReceiving = await _context.ReceivingNotes
            .CountAsync(r => !r.IsDeleted && (r.Status == "Rejected" || r.Status == "Failed"), cancellationToken);

        // Chart data for receiving by status
        dashboard.ReceivingByStatus = new List<ChartDataDto>
        {
            new() { Label = "Pending Inspection", Value = dashboard.PendingInspections, Color = "#FFC107" },
            new() { Label = "Approved", Value = dashboard.ApprovedReceiving, Color = "#28A745" },
            new() { Label = "Rejected", Value = dashboard.RejectedReceiving, Color = "#DC3545" }
        };
    }

    private async Task GetStockStatistics(DashboardDto dashboard, CancellationToken cancellationToken)
    {
        var inventoryStocks = await _context.InventoryStocks
            .Include(i => i.Item)
            .Where(i => !i.IsDeleted && i.Item != null && !i.Item.IsDeleted)
            .ToListAsync(cancellationToken);

        dashboard.TotalStockQuantity = inventoryStocks.Sum(i => i.CurrentQuantity);
        dashboard.TotalStockValue = inventoryStocks.Sum(i => i.CurrentQuantity * (i.Item?.UnitPrice ?? 0));

        dashboard.LowStockItemsCount = inventoryStocks
            .Count(i => i.Item != null && i.CurrentQuantity <= i.Item.MinStockLevel && i.CurrentQuantity > 0);

        dashboard.OutOfStockItemsCount = inventoryStocks
            .Count(i => i.CurrentQuantity == 0);
    }

    private async Task GetPropertyStatistics(DashboardDto dashboard, CancellationToken cancellationToken)
    {
        var properties = await _context.Properties
            .Include(p => p.PropertyType)
            .Include(p => p.PropertyCategory)
            .Include(p => p.Location)
            .Where(p => !p.IsDeleted)
            .OrderByDescending(p => p.CreatedAt)
            .ToListAsync(cancellationToken);

        dashboard.TotalProperties = properties.Count;
        dashboard.TotalPropertyValue = properties.Sum(p => p.UnitPrice * p.Quantity);
        dashboard.PropertiesByLocation = properties.GroupBy(p => p.LocationId).Count();
        dashboard.PropertiesByType = properties.GroupBy(p => p.PropertyTypeId).Count();

        var palette = new[] { "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#06b6d4", "#ec4899" };

        // Chart data for properties by location
        var propertiesByLocation = properties
            .GroupBy(p => p.Location?.Name ?? "Unknown")
            .Select((g, i) => new ChartDataDto
            {
                Label = g.Key,
                Value = g.Count(),
                Color = palette[i % palette.Length]
            })
            .OrderByDescending(c => c.Value)
            .Take(5)
            .ToList();

        dashboard.PropertiesByLocationChart = propertiesByLocation;

        // Chart data for properties by category (falls back to PropertyType name when category is unset)
        dashboard.PropertiesByCategoryChart = properties
            .GroupBy(p => p.PropertyCategory?.Name ?? p.PropertyType?.Name ?? "Uncategorized")
            .OrderByDescending(g => g.Count())
            .Select((g, i) => new ChartDataDto
            {
                Label = g.Key,
                Value = g.Count(),
                Color = palette[i % palette.Length]
            })
            .ToList();

        // Actual registered properties and their prices
        dashboard.RegisteredProperties = properties.Select(p => new RegisteredPropertySummaryDto
        {
            Id = p.Id,
            TagNumber = p.TagNumber,
            Name = p.Name,
            TypeName = p.PropertyType?.Name ?? string.Empty,
            CategoryName = p.PropertyCategory?.Name ?? p.PropertyType?.Name ?? string.Empty,
            LocationName = p.Location?.Name ?? string.Empty,
            UnitPrice = p.UnitPrice,
            Quantity = p.Quantity,
            TotalValue = p.UnitPrice * p.Quantity,
            PurchaseDate = p.PurchaseDate
        }).ToList();

        // Stock movements by month (last 6 months)
        var sixMonthsAgo = DateTime.UtcNow.AddMonths(-6);
        var stockMovements = await _context.StockLedgers
            .Where(l => l.CreatedDate >= sixMonthsAgo)
            .ToListAsync(cancellationToken);

        dashboard.StockMovementsByMonth = stockMovements
            .GroupBy(l => new { l.CreatedDate.Year, l.CreatedDate.Month })
            .Select(g => new ChartDataDto
            {
                Label = $"{g.Key.Year}-{g.Key.Month:D2}",
                Value = g.Sum(l => Math.Abs(l.QuantityChange))
            })
            .OrderBy(c => c.Label)
            .ToList();
    }

    private async Task GetRecentActivities(DashboardDto dashboard, CancellationToken cancellationToken)
    {
        var recentActivities = await _context.AuditTrails
            .OrderByDescending(a => a.ActionDate)
            .Take(10)
            .ToListAsync(cancellationToken);

        dashboard.RecentActivities = recentActivities.Select(a => new RecentActivityDto
        {
            Id = a.Id,
            Action = a.Action,
            EntityName = a.EntityName,
            EntityId = a.EntityId.ToString(),
            UserName = "System",
            ActionDate = a.ActionDate,
            TimeAgo = GetTimeAgo(a.ActionDate),
            Icon = GetActivityIcon(a.Action),
            Color = GetActivityColor(a.Action)
        }).ToList();

        if (dashboard.RecentActivities.Count == 0 && dashboard.RegisteredProperties.Count > 0)
        {
            dashboard.RecentActivities = dashboard.RegisteredProperties
                .Take(6)
                .Select(p => new RecentActivityDto
                {
                    Id = p.Id,
                    Action = "Property Registered",
                    EntityName = $"{p.Name} ({p.TagNumber})",
                    EntityId = p.Id.ToString(),
                    UserName = $"ETB {p.TotalValue:N0}",
                    ActionDate = p.PurchaseDate,
                    TimeAgo = GetTimeAgo(p.PurchaseDate),
                    Icon = "bi bi-building-add",
                    Color = "success"
                })
                .ToList();
        }
    }

    private async Task GetLowStockAlerts(DashboardDto dashboard, CancellationToken cancellationToken)
    {
        var lowStockItems = await _context.InventoryStocks
            .Include(i => i.Item)
            .Include(i => i.ShelfLocation)
            .Where(i => i.Item != null && i.CurrentQuantity <= i.Item.MinStockLevel && !i.IsDeleted)
            .OrderBy(i => i.CurrentQuantity)
            .Take(10)
            .ToListAsync(cancellationToken);

        dashboard.LowStockAlerts = lowStockItems.Select(i => new LowStockAlertDto
        {
            ItemId = i.ItemId,
            ItemName = i.Item?.ItemName ?? "Unknown",
            SKU = i.Item?.SKU ?? string.Empty,
            CurrentStock = i.CurrentQuantity,
            MinStockLevel = i.Item?.MinStockLevel ?? 0,
            Deficit = (i.Item?.MinStockLevel ?? 0) - i.CurrentQuantity,
            Location = i.ShelfLocation != null ? $"{i.ShelfLocation.Aisle}-{i.ShelfLocation.Rack}-{i.ShelfLocation.ShelfNumber}" : "Unknown",
            Severity = GetStockSeverity(i.CurrentQuantity, i.Item?.MinStockLevel ?? 0)
        }).ToList();

        dashboard.LowStockItemsCount = lowStockItems.Count;
    }

    private async Task GetPendingTasks(DashboardDto dashboard, CancellationToken cancellationToken)
    {
        var pendingTasks = new List<PendingTaskDto>();

        // Pending requisitions for approval
        if (_currentUser.HasPermission(Permissions.Requisitions.Approve))
        {
            var pendingRequisitions = await _context.ServiceRequests
                .Where(s => s.Status == "Pending" && !s.IsDeleted)
                .Take(5)
                .ToListAsync(cancellationToken);

            pendingTasks.AddRange(pendingRequisitions.Select(r => new PendingTaskDto
            {
                Id = r.Id,
                TaskType = "Requisition Approval",
                Description = $"Requisition {r.SRNumber}",
                Reference = r.SRNumber,
                DueDate = r.RequestDate.AddDays(2),
                Priority = "High",
                AssignedTo = string.Empty,
                Status = r.Status
            }));
        }

        // Pending inspections
        if (_currentUser.HasPermission(Permissions.Receiving.Inspect))
        {
            var pendingInspections = await _context.ReceivingNotes
                .Include(r => r.Supplier)
                .Where(r => r.Status == "PendingInspection" && !r.IsDeleted)
                .Take(5)
                .ToListAsync(cancellationToken);

            pendingTasks.AddRange(pendingInspections.Select(r => new PendingTaskDto
            {
                Id = r.Id,
                TaskType = "Inspection",
                Description = $"Inspect GRN {r.GRNNumber}",
                Reference = r.GRNNumber,
                DueDate = r.ReceivedDate.AddDays(1),
                Priority = "Medium",
                AssignedTo = r.Supplier?.SupplierName ?? "Unknown",
                Status = r.Status
            }));
        }

        dashboard.PendingTasks = pendingTasks;
    }

    private void AddQuickActions(DashboardDto dashboard)
    {
        var quickActions = new List<QuickActionDto>();

        if (_currentUser.HasPermission(Permissions.Properties.Create))
        {
            quickActions.Add(new QuickActionDto
            {
                Name = "Add Property",
                Icon = "bi-plus-circle",
                Route = "/properties/create",
                Color = "primary",
                Permission = Permissions.Properties.Create
            });
        }

        if (_currentUser.HasPermission(Permissions.Requisitions.Create))
        {
            quickActions.Add(new QuickActionDto
            {
                Name = "New Requisition",
                Icon = "bi-cart-plus",
                Route = "/requisitions/create",
                Color = "success",
                Permission = Permissions.Requisitions.Create
            });
        }

        if (_currentUser.HasPermission(Permissions.Receiving.Create))
        {
            quickActions.Add(new QuickActionDto
            {
                Name = "Create Receiving Note",
                Icon = "bi-box-seam",
                Route = "/receiving/create",
                Color = "info",
                Permission = Permissions.Receiving.Create
            });
        }

        if (_currentUser.HasPermission(Permissions.Reports.View))
        {
            quickActions.Add(new QuickActionDto
            {
                Name = "Generate Report",
                Icon = "bi-file-earmark-bar-graph",
                Route = "/reports",
                Color = "warning",
                Permission = Permissions.Reports.View
            });
        }

        dashboard.QuickActions = quickActions;
    }

    private async Task GetChartData(DashboardDto dashboard, CancellationToken cancellationToken)
    {
        var sevenDaysAgo = DateTime.UtcNow.AddDays(-6).Date;

        var createdProperties = (await _context.Properties
            .Where(p => p.CreatedAt >= sevenDaysAgo && !p.IsDeleted)
            .Select(p => p.CreatedAt)
            .ToListAsync(cancellationToken))
            .GroupBy(d => d.Date)
            .Select(g => new { Date = g.Key, Count = g.Count() })
            .ToList();

        dashboard.DailyCreatedProperties = Enumerable.Range(0, 7)
            .Select(i => sevenDaysAgo.AddDays(i))
            .Select(date => new ChartDataDto
            {
                Label = date.ToString("MM-dd"),
                Value = createdProperties.FirstOrDefault(x => x.Date == date)?.Count ?? 0
            })
            .ToList();
    }

    private string GetTimeAgo(DateTime dateTime)
    {
        var timeSpan = DateTime.UtcNow - dateTime;

        if (timeSpan.TotalSeconds < 60)
            return "just now";
        if (timeSpan.TotalMinutes < 60)
            return $"{(int)timeSpan.TotalMinutes} minute{(timeSpan.TotalMinutes >= 2 ? "s" : "")} ago";
        if (timeSpan.TotalHours < 24)
            return $"{(int)timeSpan.TotalHours} hour{(timeSpan.TotalHours >= 2 ? "s" : "")} ago";
        if (timeSpan.TotalDays < 30)
            return $"{(int)timeSpan.TotalDays} day{(timeSpan.TotalDays >= 2 ? "s" : "")} ago";
        if (timeSpan.TotalDays < 365)
            return $"{(int)(timeSpan.TotalDays / 30)} month{(timeSpan.TotalDays / 30 >= 2 ? "s" : "")} ago";

        return $"{(int)(timeSpan.TotalDays / 365)} year{(timeSpan.TotalDays / 365 >= 2 ? "s" : "")} ago";
    }

    private string GetActivityIcon(string action)
    {
        return action.ToUpper() switch
        {
            "CREATE" => "bi-plus-circle",
            "UPDATE" => "bi-pencil",
            "DELETE" => "bi-trash",
            "APPROVE" => "bi-check-circle",
            "REJECT" => "bi-x-circle",
            "TRANSFER" => "bi-arrow-left-right",
            "ISSUE" => "bi-box-arrow-right",
            "RECEIVE" => "bi-box-arrow-in-down",
            _ => "bi-clock-history"
        };
    }

    private string GetActivityColor(string action)
    {
        return action.ToUpper() switch
        {
            "CREATE" => "success",
            "UPDATE" => "info",
            "DELETE" => "danger",
            "APPROVE" => "success",
            "REJECT" => "danger",
            "TRANSFER" => "warning",
            "ISSUE" => "primary",
            "RECEIVE" => "secondary",
            _ => "secondary"
        };
    }

    private string GetStockSeverity(int currentStock, int minLevel)
    {
        if (currentStock == 0)
            return "Critical";
        if (currentStock <= minLevel * 0.3)
            return "Critical";
        if (currentStock <= minLevel * 0.6)
            return "Warning";
        return "Info";
    }
}