using Application.Common.Interfaces;
using Application.Features.Catalog.ItemMasters.Commands.CreateItemMaster;
using Application.Features.Catalog.ItemMasters.Commands.DeleteItemMaster;
using Application.Features.Catalog.ItemMasters.Commands.UpdateItemMaster;
using Application.Features.Catalog.ItemMasters.Dtos;
using Application.Features.Catalog.ItemMasters.Queries.GetItemMasterById;
using Application.Features.Catalog.ItemMasters.Queries.GetItemMasters;
using Application.Features.Catalog.ItemMasters.Queries.GetItemsByCategory;
using Application.Features.Catalog.ItemMasters.Queries.GetLowStockItems;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PAS.API.Configurations;
using PAS.API.Models.Responses;
using Swashbuckle.AspNetCore.Annotations;
using System.Text.Json;

namespace PAS.API.Controllers;

[Authorize]
public class ItemMastersController : BaseApiController
{
    private static readonly SemaphoreSlim ClassificationLock = new(1, 1);
    private static readonly JsonSerializerOptions ClassificationJsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    private readonly ILogger<ItemMastersController> _logger;
    private readonly FileStorageSettings _fileStorage;

    public ItemMastersController(
        ILogger<ItemMastersController> logger,
        IOptions<FileStorageSettings> fileStorageOptions)
    {
        _logger = logger;
        _fileStorage = fileStorageOptions.Value;
    }

    public class ItemClassificationRecord
    {
        public Guid ItemId { get; set; }
        public Guid? PropertyTypeId { get; set; }
        public string PropertyTypeName { get; set; } = string.Empty;
        public Guid? PropertyCategoryId { get; set; }
        public string PropertyCategoryName { get; set; } = string.Empty;
    }

    public record SetItemClassificationRequest(
        Guid? PropertyTypeId,
        string? PropertyTypeName,
        Guid? PropertyCategoryId,
        string? PropertyCategoryName);

    private string GetClassificationsPath()
    {
        var baseDir = !string.IsNullOrWhiteSpace(_fileStorage.LocalPath)
            ? Path.GetFullPath(_fileStorage.LocalPath)
            : Path.Combine(AppContext.BaseDirectory, "App_Data");
        Directory.CreateDirectory(baseDir);
        return Path.Combine(baseDir, "item-classifications.json");
    }

    private async Task<List<ItemClassificationRecord>> ReadClassificationsAsync(CancellationToken ct)
    {
        var path = GetClassificationsPath();
        if (!System.IO.File.Exists(path))
            return new List<ItemClassificationRecord>();
        var json = await System.IO.File.ReadAllTextAsync(path, ct);
        if (string.IsNullOrWhiteSpace(json))
            return new List<ItemClassificationRecord>();
        return JsonSerializer.Deserialize<List<ItemClassificationRecord>>(json, ClassificationJsonOpts)
               ?? new List<ItemClassificationRecord>();
    }

    private async Task WriteClassificationsAsync(List<ItemClassificationRecord> list, CancellationToken ct)
    {
        var path = GetClassificationsPath();
        var json = JsonSerializer.Serialize(list, ClassificationJsonOpts);
        await System.IO.File.WriteAllTextAsync(path, json, ct);
    }

    /// <summary>
    /// Get all items with pagination
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Get all items with pagination")]
    [ProducesResponseType(typeof(ApiResponse<PaginatedResponse<ItemMasterListDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<PaginatedResponse<ItemMasterListDto>>>> GetItems(
        [FromQuery] string? searchTerm = null,
        [FromQuery] Guid? categoryId = null,
        [FromQuery] bool? lowStockOnly = null,
        [FromQuery] bool? requiresInspection = null,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 10)
    {
        var query = new GetItemMastersQuery
        {
            SearchTerm = searchTerm,
            CategoryId = categoryId,
            LowStockOnly = lowStockOnly,
            RequiresInspection = requiresInspection,
            PageNumber = pageNumber,
            PageSize = pageSize
        };

        var result = await Mediator.Send(query);

        if (result.Succeeded && result.Data != null)
        {
            var paginatedResponse = new PaginatedResponse<ItemMasterListDto>
            {
                Items = result.Data.Items,
                PageNumber = result.Data.PageNumber,
                TotalPages = result.Data.TotalPages,
                TotalCount = result.Data.TotalCount,
                HasPreviousPage = result.Data.HasPreviousPage,
                HasNextPage = result.Data.HasNextPage
            };
            return Ok(ApiResponse<PaginatedResponse<ItemMasterListDto>>.SuccessResponse(paginatedResponse));
        }

        return HandleResult(result);
    }

    /// <summary>
    /// Get item by ID
    /// </summary>
    [HttpGet("{id}")]
    [SwaggerOperation(Summary = "Get item by ID")]
    [ProducesResponseType(typeof(ApiResponse<ItemMasterDetailDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ApiResponse<ItemMasterDetailDto>>> GetItemById(Guid id)
    {
        var query = new GetItemMasterByIdQuery(id);
        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Get items by category
    /// </summary>
    [HttpGet("by-category/{categoryId}")]
    [SwaggerOperation(Summary = "Get items by category")]
    [ProducesResponseType(typeof(ApiResponse<List<ItemMasterListDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<List<ItemMasterListDto>>>> GetItemsByCategory(Guid categoryId)
    {
        var query = new GetItemsByCategoryQuery(categoryId);
        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Get low stock items
    /// </summary>
    [HttpGet("low-stock")]
    [SwaggerOperation(Summary = "Get low stock items")]
    [ProducesResponseType(typeof(ApiResponse<List<LowStockItemDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<List<LowStockItemDto>>>> GetLowStockItems()
    {
        var query = new GetLowStockItemsQuery();
        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Create a new item
    /// </summary>
    [HttpPost]
    [SwaggerOperation(Summary = "Create a new item")]
    [ProducesResponseType(typeof(ApiResponse<Guid>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ApiResponse<Guid>>> CreateItem(CreateItemMasterCommand command)
    {
        _logger.LogInformation("Creating new item: {Name}", command.ItemName);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Update an existing item
    /// </summary>
    [HttpPut("{id}")]
    [SwaggerOperation(Summary = "Update an existing item")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateItem(Guid id, UpdateItemMasterCommand command)
    {
        if (id != command.Id)
        {
            return BadRequest(ApiResponse<object>.ErrorResponse("ID mismatch", 400));
        }

        _logger.LogInformation("Updating item: {Id}", id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Delete an item
    /// </summary>
    [HttpDelete("{id}")]
    [SwaggerOperation(Summary = "Delete an item")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteItem(Guid id)
    {
        _logger.LogInformation("Deleting item: {Id}", id);
        var command = new DeleteItemMasterCommand(id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Get PropertyType (broad) and PropertyCategory (functional) classifications for all catalog items
    /// </summary>
    [HttpGet("classifications")]
    [SwaggerOperation(Summary = "Get PropertyType & PropertyCategory mappings for items")]
    public async Task<ActionResult<ApiResponse<List<ItemClassificationRecord>>>> GetClassifications(
        CancellationToken ct = default)
    {
        await ClassificationLock.WaitAsync(ct);
        try
        {
            var items = await ReadClassificationsAsync(ct);
            return Ok(ApiResponse<List<ItemClassificationRecord>>.SuccessResponse(items));
        }
        finally
        {
            ClassificationLock.Release();
        }
    }

    /// <summary>
    /// Save PropertyType (Required) and PropertyCategory (Optional) classification for a catalog item
    /// </summary>
    [HttpPut("{id:guid}/classification")]
    [SwaggerOperation(Summary = "Set PropertyType & PropertyCategory for an item")]
    public async Task<ActionResult<ApiResponse<ItemClassificationRecord>>> SetClassification(
        Guid id,
        [FromBody] SetItemClassificationRequest request,
        [FromServices] IApplicationDbContext db,
        CancellationToken ct = default)
    {
        var itemExists = await db.ItemMasters.AnyAsync(i => i.Id == id && !i.IsDeleted, ct);
        if (!itemExists)
            return NotFound(ApiResponse<object>.ErrorResponse("Item not found.", 404));

        string typeName = request.PropertyTypeName?.Trim() ?? string.Empty;
        if (request.PropertyTypeId.HasValue && string.IsNullOrWhiteSpace(typeName))
        {
            var pt = await db.PropertyTypes.AsNoTracking().FirstOrDefaultAsync(t => t.Id == request.PropertyTypeId.Value && !t.IsDeleted, ct);
            typeName = pt?.Name ?? string.Empty;
        }

        string catName = request.PropertyCategoryName?.Trim() ?? string.Empty;
        if (request.PropertyCategoryId.HasValue && string.IsNullOrWhiteSpace(catName))
        {
            var pCat = await db.PropertyCategories.AsNoTracking().FirstOrDefaultAsync(c => c.Id == request.PropertyCategoryId.Value && !c.IsDeleted, ct);
            if (pCat != null)
            {
                catName = pCat.Name;
            }
            else
            {
                var cat = await db.Categories.AsNoTracking().FirstOrDefaultAsync(c => c.Id == request.PropertyCategoryId.Value && !c.IsDeleted, ct);
                catName = cat?.Name ?? string.Empty;
            }
        }

        var record = new ItemClassificationRecord
        {
            ItemId = id,
            PropertyTypeId = request.PropertyTypeId,
            PropertyTypeName = typeName,
            PropertyCategoryId = request.PropertyCategoryId,
            PropertyCategoryName = catName
        };

        await ClassificationLock.WaitAsync(ct);
        try
        {
            var list = await ReadClassificationsAsync(ct);
            list.RemoveAll(x => x.ItemId == id);
            list.Add(record);
            await WriteClassificationsAsync(list, ct);
        }
        finally
        {
            ClassificationLock.Release();
        }

        return Ok(ApiResponse<ItemClassificationRecord>.SuccessResponse(record, "Item type and category saved."));
    }
}