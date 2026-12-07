using Application.Common.Mappings;
using AutoMapper;
using Domain.Catalog;

namespace Application.Features.Catalog.ItemMasters.Dtos;

public class ItemMasterDetailDto : ItemMasterDto
{
    public List<ItemStockLocationDto> StockLocations { get; set; } = new();
    public List<ItemMovementDto> RecentMovements { get; set; } = new();
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }

    public new void Mapping(Profile profile)
    {
        profile.CreateMap<ItemMaster, ItemMasterDetailDto>()
            .ForMember(d => d.CategoryName, opt => opt.MapFrom(s => s.Category != null ? s.Category.Name : string.Empty))
            .ForMember(d => d.TotalStock, opt => opt.Ignore())
            .ForMember(d => d.AvailableStock, opt => opt.Ignore())
            .ForMember(d => d.StockLocations, opt => opt.Ignore())
            .ForMember(d => d.RecentMovements, opt => opt.Ignore());
    }
}

public class ItemStockLocationDto
{
    public Guid ShelfId { get; set; }
    public string ShelfLocation { get; set; } = string.Empty;
    public string WarehouseName { get; set; } = string.Empty;
    public int CurrentQuantity { get; set; }
    public int ReservedQuantity { get; set; }
    public int AvailableQuantity { get; set; }
}

public class ItemMovementDto
{
    public DateTime Date { get; set; }
    public string TransactionType { get; set; } = string.Empty;
    public int QuantityChange { get; set; }
    public string Reference { get; set; } = string.Empty;
    public string ShelfLocation { get; set; } = string.Empty;
}