using Application.Common.Security;
using MediatR;

namespace Application.Features.Catalog.ItemMasters.Commands.CreateItemMaster;

[Authorize(Permissions = Permissions.Items.Create)]
public record CreateItemMasterCommand : IRequest<Result<Guid>>
{
    public string SKU { get; init; } = string.Empty;
    public string ItemName { get; init; } = string.Empty;
    public Guid CategoryId { get; init; }
    public string? CategoryName { get; init; }
    public string UnitOfMeasure { get; init; } = string.Empty;
    public bool RequiresInspection { get; init; }
    public int MinStockLevel { get; init; }
    public int InitialStock { get; init; }
    public int CurrentStock { get; init; }
    public Guid? WarehouseId { get; init; }
    public Guid? ShelfId { get; init; }
    public decimal UnitPrice { get; init; }
    public string Status { get; init; } = "Active";
    /// <summary>
    /// Optional company-provided QR code / barcode value.
    /// If omitted, the system auto-generates a unique QR payload.
    /// </summary>
    public string? QrCode { get; init; }
}