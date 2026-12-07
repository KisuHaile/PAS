using Application.Events;
using MediatR;

namespace Application.Features.Catalog.ItemMasters.Commands.CreateItemMaster;

public class CreateItemMasterCommandHandler : IRequestHandler<CreateItemMasterCommand, Result<Guid>>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;
    private readonly IMediator _mediator;

    public CreateItemMasterCommandHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser,
        IMediator mediator)
    {
        _context = context;
        _currentUser = currentUser;
        _mediator = mediator;
    }

    public async Task<Result<Guid>> Handle(CreateItemMasterCommand request, CancellationToken cancellationToken)
    {
        var existingSku = await _context.ItemMasters
            .AnyAsync(i => i.SKU == request.SKU && !i.IsDeleted, cancellationToken);

        if (existingSku)
        {
            return Result<Guid>.Failure($"SKU '{request.SKU}' already exists.");
        }

        Guid parsedGuid = Guid.Empty;
        bool isGuid = !string.IsNullOrWhiteSpace(request.CategoryName) && Guid.TryParse(request.CategoryName, out parsedGuid);
        var category = await _context.Categories
            .FirstOrDefaultAsync(c =>
                (request.CategoryId != Guid.Empty && c.Id == request.CategoryId) ||
                (isGuid && c.Id == parsedGuid) ||
                (!string.IsNullOrWhiteSpace(request.CategoryName) && c.Name.ToLower() == request.CategoryName.Trim().ToLower()),
                cancellationToken);

        // Fallback: Pick the first active category if no match
        if (category == null)
        {
            category = await _context.Categories.FirstOrDefaultAsync(c => !c.IsDeleted, cancellationToken);
        }
        if (category == null)
        {
            return Result<Guid>.Failure("No category available in the system.");
        }
        int initialStock = request.InitialStock > 0 ? request.InitialStock : request.CurrentStock;
        Domain.Storage.ShelfLocation? targetShelf = null;

        if (initialStock > 0)
        {
            if (request.ShelfId.HasValue && request.ShelfId.Value != Guid.Empty)
            {
                targetShelf = await _context.ShelfLocations
                    .FirstOrDefaultAsync(s => s.Id == request.ShelfId.Value && !s.IsDeleted, cancellationToken);

                if (targetShelf == null)
                {
                    return Result<Guid>.Failure("Selected shelf location was not found.");
                }

                if (request.WarehouseId.HasValue && request.WarehouseId.Value != Guid.Empty && targetShelf.WarehouseId != request.WarehouseId.Value)
                {
                    return Result<Guid>.Failure("Selected shelf does not belong to the selected warehouse.");
                }
            }
            else if (request.WarehouseId.HasValue && request.WarehouseId.Value != Guid.Empty)
            {
                targetShelf = await _context.ShelfLocations
                    .FirstOrDefaultAsync(s => s.WarehouseId == request.WarehouseId.Value && !s.IsDeleted, cancellationToken);

                if (targetShelf == null)
                {
                    return Result<Guid>.Failure("Selected warehouse has no shelf locations. Please create a shelf first.");
                }
            }
            else
            {
                return Result<Guid>.Failure("Warehouse and shelf location are required when setting initial stock.");
            }
        }

        var item = new ItemMaster(
            request.SKU,
            request.ItemName,
            category.Id,
            request.UnitOfMeasure,
            request.RequiresInspection,
            request.MinStockLevel,
            request.UnitPrice,
            request.Status,
            request.QrCode);
        _context.ItemMasters.Add(item);
        await _context.SaveChangesAsync(cancellationToken);

        if (initialStock > 0 && targetShelf != null)
        {
            var stock = new Domain.Storage.InventoryStock(item.Id, targetShelf.Id, initialStock);
            _context.InventoryStocks.Add(stock);

            var ledger = new Domain.Storage.StockLedger(
                item.Id,
                targetShelf.Id,
                initialStock,
                "INITIAL",
                stock.Id);
            typeof(Domain.Storage.StockLedger).GetProperty("Reason")?.SetValue(ledger, "Initial Stock upon creation");
            _context.StockLedgers.Add(ledger);

            await _context.SaveChangesAsync(cancellationToken);
        }

        var auditTrail = new AuditTrail(
            _currentUser.UserGuid ?? Guid.Empty,
            "CREATE",
            nameof(ItemMaster),
            item.Id);
        _context.AuditTrails.Add(auditTrail);
        await _context.SaveChangesAsync(cancellationToken);

        await _mediator.Publish(new EntityCreatedEvent<ItemMaster>(item, _currentUser.UserGuid), cancellationToken);

        return Result<Guid>.Success(item.Id);
    }
}