using MediatR;

namespace Application.Features.Storage.InventoryStock.Commands;

public class AssignStockToShelfCommandHandler : IRequestHandler<AssignStockToShelfCommand, Result<Guid>>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;
    private readonly IMediator _mediator;

    public AssignStockToShelfCommandHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser,
        IMediator mediator)
    {
        _context = context;
        _currentUser = currentUser;
        _mediator = mediator;
    }

    public async Task<Result<Guid>> Handle(AssignStockToShelfCommand request, CancellationToken cancellationToken)
    {
        if (!_currentUser.UserGuid.HasValue)
        {
            return Result<Guid>.Failure("User not authenticated.");
        }

        if (request.Quantity <= 0)
        {
            return Result<Guid>.Failure("Quantity must be greater than 0.");
        }

        var item = await _context.ItemMasters
            .FirstOrDefaultAsync(i => i.Id == request.ItemId && !i.IsDeleted, cancellationToken);
        if (item == null)
        {
            return Result<Guid>.Failure("Item not found.");
        }

        var shelf = await _context.ShelfLocations
            .FirstOrDefaultAsync(s => s.Id == request.ShelfId && !s.IsDeleted, cancellationToken);
        if (shelf == null)
        {
            return Result<Guid>.Failure("Shelf location not found.");
        }

        if (!shelf.IsActive)
        {
            return Result<Guid>.Failure("Cannot add items to an inactive shelf.");
        }

        var currentShelfTotal = await _context.InventoryStocks
            .Where(s => s.ShelfId == request.ShelfId && !s.IsDeleted)
            .SumAsync(s => (int?)s.CurrentQuantity, cancellationToken) ?? 0;

        if (shelf.Capacity > 0 && currentShelfTotal + request.Quantity > shelf.Capacity)
        {
            var remaining = Math.Max(0, shelf.Capacity - currentShelfTotal);
            return Result<Guid>.Failure($"Quantity exceeds shelf capacity ({remaining} unit(s) remaining).");
        }

        var inventory = await _context.InventoryStocks
            .FirstOrDefaultAsync(s => s.ItemId == request.ItemId && s.ShelfId == request.ShelfId, cancellationToken);

        var isNew = inventory == null;
        if (inventory == null)
        {
            inventory = new Domain.Storage.InventoryStock(request.ItemId, request.ShelfId, request.Quantity);
            if (!string.IsNullOrWhiteSpace(request.BatchNumber))
            {
                typeof(Domain.Storage.InventoryStock)
                    .GetProperty(nameof(Domain.Storage.InventoryStock.BatchNumber))
                    ?.SetValue(inventory, request.BatchNumber.Trim());
            }
            _context.InventoryStocks.Add(inventory);
        }
        else
        {
            var baseQty = inventory.IsDeleted ? 0 : inventory.CurrentQuantity;
            if (inventory.IsDeleted)
            {
                typeof(Domain.Storage.InventoryStock)
                    .GetProperty(nameof(Domain.Storage.InventoryStock.IsDeleted))
                    ?.SetValue(inventory, false);
            }
            typeof(Domain.Storage.InventoryStock)
                .GetProperty(nameof(Domain.Storage.InventoryStock.CurrentQuantity))
                ?.SetValue(inventory, baseQty + request.Quantity);
            if (!string.IsNullOrWhiteSpace(request.BatchNumber))
            {
                typeof(Domain.Storage.InventoryStock)
                    .GetProperty(nameof(Domain.Storage.InventoryStock.BatchNumber))
                    ?.SetValue(inventory, request.BatchNumber.Trim());
            }
            inventory.MarkUpdated();
        }

        var ledger = new Domain.Storage.StockLedger(
            request.ItemId,
            request.ShelfId,
            request.Quantity,
            "STOCK_IN",
            inventory.Id);
        if (!string.IsNullOrWhiteSpace(request.BatchNumber))
        {
            typeof(Domain.Storage.StockLedger)
                .GetProperty(nameof(Domain.Storage.StockLedger.BatchNumber))
                ?.SetValue(ledger, request.BatchNumber.Trim());
        }
        _context.StockLedgers.Add(ledger);

        var auditTrail = new AuditTrail(
            _currentUser.UserGuid.Value,
            isNew ? "CREATE" : "UPDATE",
            nameof(Domain.Storage.InventoryStock),
            inventory.Id);
        _context.AuditTrails.Add(auditTrail);

        await _context.SaveChangesAsync(cancellationToken);

        await _mediator.Publish(new EntityUpdatedEvent<Domain.Storage.InventoryStock>(
            inventory,
            new Domain.Storage.InventoryStock(request.ItemId, request.ShelfId, Math.Max(0, inventory.CurrentQuantity - request.Quantity)),
            _currentUser.UserGuid), cancellationToken);

        return Result<Guid>.Success(inventory.Id);
    }
}
