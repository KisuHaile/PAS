using Application.Features.Storage.ShelfLocations.Dtos;
using MediatR;
using Microsoft.Extensions.Logging;

namespace Application.Features.Storage.ShelfLocations.Queries;

public class GetShelfLocationsQueryHandler : IRequestHandler<GetShelfLocationsQuery, Result<PaginatedList<ShelfLocationListDto>>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;
    private readonly ILogger<GetShelfLocationsQueryHandler> _logger;

    public GetShelfLocationsQueryHandler(IApplicationDbContext context, IMapper mapper, ILogger<GetShelfLocationsQueryHandler> logger)
    {
        _context = context;
        _mapper = mapper;
        _logger = logger;
    }

    public async Task<Result<PaginatedList<ShelfLocationListDto>>> Handle(GetShelfLocationsQuery request, CancellationToken cancellationToken)
    {
        try
        {
            var query = _context.ShelfLocations
                .Where(s => !s.IsDeleted)
                .AsNoTracking();

            // Apply filters
            if (request.WarehouseId.HasValue)
            {
                query = query.Where(s => s.WarehouseId == request.WarehouseId);
            }

            if (!string.IsNullOrWhiteSpace(request.Zone))
            {
                query = query.Where(s => s.Zone == request.Zone);
            }

            if (!string.IsNullOrWhiteSpace(request.BinType))
            {
                query = query.Where(s => s.BinType == request.BinType);
            }

            if (request.IsActive.HasValue)
            {
                query = query.Where(s => s.IsActive == request.IsActive);
            }

            if (request.HasInventory.HasValue)
            {
                if (request.HasInventory.Value)
                    query = query.Where(s => _context.InventoryStocks.Any(i => i.ShelfId == s.Id && !i.IsDeleted && i.CurrentQuantity > 0));
                else
                    query = query.Where(s => !_context.InventoryStocks.Any(i => i.ShelfId == s.Id && !i.IsDeleted && i.CurrentQuantity > 0));
            }

            if (!string.IsNullOrWhiteSpace(request.SearchTerm))
            {
                query = query.Where(s =>
                    s.Aisle.Contains(request.SearchTerm) ||
                    s.Rack.Contains(request.SearchTerm) ||
                    s.ShelfNumber.Contains(request.SearchTerm) ||
                    s.QRCodeValue.Contains(request.SearchTerm) ||
                    (s.Zone != null && s.Zone.Contains(request.SearchTerm)));
            }

            var orderedQuery = query
                .OrderBy(s => s.Warehouse != null ? s.Warehouse.WarehouseName : string.Empty)
                .ThenBy(s => s.Aisle)
                .ThenBy(s => s.Rack)
                .ThenBy(s => s.ShelfNumber);

            var projectedQuery = orderedQuery.Select(s => new ShelfLocationListDto
            {
                Id = s.Id,
                WarehouseId = s.WarehouseId,
                WarehouseName = s.Warehouse != null ? s.Warehouse.WarehouseName : string.Empty,
                Aisle = s.Aisle,
                Rack = s.Rack,
                ShelfNumber = s.ShelfNumber,
                Zone = s.Zone ?? string.Empty,
                BinType = s.BinType ?? string.Empty,
                FullAddress = (s.Aisle != null ? s.Aisle : "") + "-" + (s.Rack != null ? s.Rack : "") + "-" + (s.ShelfNumber != null ? s.ShelfNumber : ""),
                QRCodeValue = s.QRCodeValue ?? string.Empty,
                IsActive = s.IsActive,
                ItemCount = s.InventoryStocks.Count(i => !i.IsDeleted && i.CurrentQuantity > 0),
                TotalQuantity = s.InventoryStocks.Where(i => !i.IsDeleted).Sum(i => (int?)i.CurrentQuantity) ?? 0,
                TotalValue = s.InventoryStocks.Where(i => !i.IsDeleted).Sum(i => (decimal?)(i.CurrentQuantity * (i.Item != null ? i.Item.UnitPrice : 0m))) ?? 0m,
                Capacity = s.Capacity,
                CreatedAt = s.CreatedAt
            });

            var paginatedShelves = await projectedQuery
                .OrderBy(s => s.Aisle)
                .ThenBy(s => s.Rack)
                .ThenBy(s => s.ShelfNumber)
                .PaginatedListAsync(request.PageNumber, request.PageSize);

            return Result<PaginatedList<ShelfLocationListDto>>.Success(paginatedShelves);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error retrieving shelf locations: {Message}", ex.Message);
            return Result<PaginatedList<ShelfLocationListDto>>.Failure($"An error occurred while retrieving shelf locations: {ex.Message}");
        }
    }
}
