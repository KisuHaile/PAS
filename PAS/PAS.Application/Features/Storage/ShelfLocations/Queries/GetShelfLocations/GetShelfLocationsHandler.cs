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
                .Include(s => s.Warehouse)
                .Include(s => s.InventoryStocks)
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
                    query = query.Where(s => s.InventoryStocks.Any(i => i.CurrentQuantity > 0));
            else
                    query = query.Where(s => !s.InventoryStocks.Any(i => i.CurrentQuantity > 0));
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
                FullAddress = s.Aisle + "-" + s.Rack + "-" + s.ShelfNumber,
                QRCodeValue = s.QRCodeValue,
                IsActive = s.IsActive,
                ItemCount = _context.InventoryStocks.Count(i => i.ShelfId == s.Id && !i.IsDeleted && i.CurrentQuantity > 0),
                TotalQuantity = _context.InventoryStocks
                    .Where(i => i.ShelfId == s.Id && !i.IsDeleted && i.CurrentQuantity > 0)
                    .Sum(i => (int?)i.CurrentQuantity) ?? 0,
                Capacity = s.Capacity,
                CreatedAt = s.CreatedAt
            });

            var paginatedShelves = await projectedQuery
                .PaginatedListAsync(request.PageNumber, request.PageSize);

            return Result<PaginatedList<ShelfLocationListDto>>.Success(paginatedShelves);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error retrieving shelf locations");
            return Result<PaginatedList<ShelfLocationListDto>>.Failure("An error occurred while retrieving shelf locations.");
        }
    }
}
