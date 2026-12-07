using Application.Common.Security;
using MediatR;

namespace Application.Features.Storage.InventoryStock.Commands;

[Authorize(Permissions = Permissions.Inventory.Adjust)]
public record AssignStockToShelfCommand : IRequest<Result<Guid>>
{
    public Guid ItemId { get; init; }
    public Guid ShelfId { get; init; }
    public int Quantity { get; init; }
    public string? BatchNumber { get; init; }
    public string? Remarks { get; init; }
}
