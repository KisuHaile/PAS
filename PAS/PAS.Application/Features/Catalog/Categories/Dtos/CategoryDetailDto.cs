using Application.Common.Mappings;
using AutoMapper;
using Domain.Catalog;

namespace Application.Features.Catalog.Categories.Dtos;

public class CategoryDetailDto : CategoryDto
{
    public List<CategoryDto> SubCategories { get; set; } = new();
    public List<CategoryItemDto> Items { get; set; } = new();
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }

    public new void Mapping(Profile profile)
    {
        profile.CreateMap<Category, CategoryDetailDto>()
            .ForMember(d => d.ParentCategoryName, opt => opt.Ignore())
            .ForMember(d => d.SubCategoriesCount, opt => opt.Ignore())
            .ForMember(d => d.ItemsCount, opt => opt.Ignore())
            .ForMember(d => d.SubCategories, opt => opt.Ignore())
            .ForMember(d => d.Items, opt => opt.Ignore());
    }
}

public class CategoryItemDto
{
    public Guid Id { get; set; }
    public string SKU { get; set; } = string.Empty;
    public string ItemName { get; set; } = string.Empty;
    public string UnitOfMeasure { get; set; } = string.Empty;
    public decimal UnitPrice { get; set; }
    public int CurrentStock { get; set; }
}