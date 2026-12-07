using MediatR;

namespace Application.Features.Storage.InventoryStock.Commands;

public class AdjustStockCommandHandler : IRequestHandler<AdjustStockCommand, Result>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;
    private readonly IMediator _mediator;

    public AdjustStockCommandHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser,
        IMediator mediator)
    {
        _context = context;
        _currentUser = currentUser;
        _mediator = mediator;
    }

    public async Task<Result> Handle(AdjustStockCommand request, CancellationToken cancellationToken)
    {
        if (!_currentUser.UserGuid.HasValue)
        {
            return Result.Failure("User not authenticated.");
        }

        var inventory = await _context.InventoryStocks
        .Include(i => i.Item)
        .Include(i => i.ShelfLocation)
        .FirstOrDefaultAsync(i =>
            (request.InventoryId != Guid.Empty && i.Id == request.InventoryId) ||
            (request.ItemId.HasValue && request.ItemId.Value != Guid.Empty &&
             (!request.ShelfId.HasValue || i.ShelfId == request.ShelfId.Value) &&
             i.ItemId == request.ItemId.Value && !i.IsDeleted),
            cancellationToken);

        if (inventory == null)
        {
            var targetItemId = request.ItemId ?? (request.InventoryId != Guid.Empty ? request.InventoryId : Guid.Empty);
            var item = await _context.ItemMasters.FirstOrDefaultAsync(it => it.Id == targetItemId && !it.IsDeleted, cancellationToken);

            if (item == null)
            {
                throw new NotFoundException(nameof(Domain.Storage.InventoryStock), request.InventoryId != Guid.Empty ? request.InventoryId : targetItemId);
            }
            var targetShelfId = request.ShelfId.HasValue && request.ShelfId.Value != Guid.Empty
            ? request.ShelfId.Value
            : (await _context.ShelfLocations.FirstOrDefaultAsync(s => !s.IsDeleted, cancellationToken))?.Id
              ?? throw new NotFoundException(nameof(Domain.Storage.ShelfLocation), "No valid shelf found for stock placement.");
                inventory = new Domain.Storage.InventoryStock(item.Id, targetShelfId, 0);
                _context.InventoryStocks.Add(inventory);
                await _context.SaveChangesAsync(cancellationToken);
        }
        
        int targetQuantity = request.NewQuantity;
        if (!string.IsNullOrEmpty(request.AdjustmentType))
        {
            if (request.AdjustmentType.Equals("increase", StringComparison.OrdinalIgnoreCase))
                targetQuantity = inventory.CurrentQuantity + request.Quantity;
            else if (request.AdjustmentType.Equals("decrease", StringComparison.OrdinalIgnoreCase))
                targetQuantity = Math.Max(0, inventory.CurrentQuantity - request.Quantity);
            else if (request.AdjustmentType.Equals("set", StringComparison.OrdinalIgnoreCase))
                targetQuantity = request.Quantity;
        }
        if (targetQuantity < 0)
        {
            return Result.Failure("New quantity cannot be negative.");
        }

        int quantityChange = targetQuantity - inventory.CurrentQuantity;

        var oldInventory = new Domain.Storage.InventoryStock(
            inventory.ItemId,
            inventory.ShelfId,
            inventory.CurrentQuantity);
        inventory.SetCurrentQuantity(targetQuantity);

        // Create stock ledger entry for adjustment
        var ledger = new Domain.Storage.StockLedger(
            inventory.ItemId,
            inventory.ShelfId,
            quantityChange,
            "ADJUSTMENT",
            inventory.Id);
        typeof(Domain.Storage.StockLedger).GetProperty("Reason")?.SetValue(ledger, request.Reason);
        typeof(Domain.Storage.StockLedger).GetProperty("Remarks")?.SetValue(ledger, request.Remarks);
        _context.StockLedgers.Add(ledger);
        // Create audit trail
        var auditTrail = new AuditTrail(
            _currentUser.UserGuid.Value,
            "ADJUST",
            nameof(Domain.Storage.InventoryStock),
            inventory.Id);
        _context.AuditTrails.Add(auditTrail);
        try
        {
            await _context.SaveChangesAsync(cancellationToken);
        }
        catch (Microsoft.EntityFrameworkCore.DbUpdateException ex)
        {
            var innerMsg = ex.InnerException?.Message ?? ex.Message;
            return Result.Failure($"Database error while saving stock adjustment: {innerMsg}");
        }

        await _mediator.Publish(new EntityUpdatedEvent<Domain.Storage.InventoryStock>(inventory, oldInventory, _currentUser.UserGuid), cancellationToken);
        return Result.Success();
    }
}
