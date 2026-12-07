using Application.Common.Interfaces;
using Application.Features.Receiving.Suppliers.Commands.CreateSupplier;
using Application.Features.Receiving.Suppliers.Commands.DeleteSupplier;
using Application.Features.Receiving.Suppliers.Commands.UpdateSupplier;
using Application.Features.Receiving.Suppliers.Dtos;
using Application.Features.Receiving.Suppliers.Queries.GetSupplierById;
using Application.Features.Receiving.Suppliers.Queries.GetSuppliers;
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
public class SuppliersController : BaseApiController
{
    private static readonly SemaphoreSlim CategoryFileLock = new(1, 1);
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    private readonly ILogger<SuppliersController> _logger;
    private readonly FileStorageSettings _fileStorage;

    public SuppliersController(
        ILogger<SuppliersController> logger,
        IOptions<FileStorageSettings> fileStorageOptions)
    {
        _logger = logger;
        _fileStorage = fileStorageOptions.Value;
    }

    public class SupplierCategoryMapping
    {
        public Guid SupplierId { get; set; }
        public Guid? PropertyTypeId { get; set; }
        public string PropertyTypeName { get; set; } = string.Empty;
        public Guid? PropertyCategoryId { get; set; }
        public string PropertyCategoryName { get; set; } = string.Empty;
        public Guid? CategoryId { get; set; }
        public string CategoryName { get; set; } = string.Empty;
        public List<string> DerivedCategories { get; set; } = new();
    }

    public record SetSupplierCategoryRequest(
        Guid? PropertyTypeId,
        string? PropertyTypeName,
        Guid? PropertyCategoryId,
        string? PropertyCategoryName,
        Guid? CategoryId,
        string? CategoryName);

    private string GetSupplyCategoriesPath()
    {
        var baseDir = !string.IsNullOrWhiteSpace(_fileStorage.LocalPath)
            ? Path.GetFullPath(_fileStorage.LocalPath)
            : Path.Combine(AppContext.BaseDirectory, "App_Data");
        Directory.CreateDirectory(baseDir);
        return Path.Combine(baseDir, "supplier-categories.json");
    }

    private async Task<List<SupplierCategoryMapping>> ReadMappingsAsync(CancellationToken ct)
    {
        var path = GetSupplyCategoriesPath();
        if (!System.IO.File.Exists(path))
            return new List<SupplierCategoryMapping>();
        var json = await System.IO.File.ReadAllTextAsync(path, ct);
        if (string.IsNullOrWhiteSpace(json))
            return new List<SupplierCategoryMapping>();
        return JsonSerializer.Deserialize<List<SupplierCategoryMapping>>(json, JsonOpts)
               ?? new List<SupplierCategoryMapping>();
    }

    private async Task WriteMappingsAsync(List<SupplierCategoryMapping> list, CancellationToken ct)
    {
        var path = GetSupplyCategoriesPath();
        var json = JsonSerializer.Serialize(list, JsonOpts);
        await System.IO.File.WriteAllTextAsync(path, json, ct);
    }

    /// <summary>
    /// Get all suppliers
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Get all suppliers")]
    [ProducesResponseType(typeof(ApiResponse<List<SupplierDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<List<SupplierDto>>>> GetSuppliers(
        [FromQuery] string? searchTerm = null)
    {
        var query = new GetSuppliersQuery
        {
            SearchTerm = searchTerm,
            PageSize = 100
        };

        var result = await Mediator.Send(query);
        if (result.Succeeded && result.Data != null)
        {
            return Ok(ApiResponse<IReadOnlyList<SupplierDto>>.SuccessResponse(result.Data.Items));
        }
        return HandleResult(result);
    }

    /// <summary>
    /// Get supplier by ID
    /// </summary>
    [HttpGet("{id}")]
    [SwaggerOperation(Summary = "Get supplier by ID")]
    [ProducesResponseType(typeof(ApiResponse<SupplierDetailDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ApiResponse<SupplierDetailDto>>> GetSupplierById(Guid id)
    {
        var query = new GetSupplierByIdQuery(id);
        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Create a new supplier
    /// </summary>
    [HttpPost]
    [SwaggerOperation(Summary = "Create a new supplier")]
    [ProducesResponseType(typeof(ApiResponse<Guid>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ApiResponse<Guid>>> CreateSupplier(CreateSupplierCommand command)
    {
        _logger.LogInformation("Creating new supplier: {Name}", command.SupplierName);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Update an existing supplier
    /// </summary>
    [HttpPut("{id}")]
    [SwaggerOperation(Summary = "Update an existing supplier")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateSupplier(Guid id, UpdateSupplierCommand command)
    {
        if (id != command.Id)
        {
            return BadRequest(ApiResponse<object>.ErrorResponse("ID mismatch", 400));
        }

        _logger.LogInformation("Updating supplier: {Id}", id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Delete a supplier
    /// </summary>
    [HttpDelete("{id}")]
    [SwaggerOperation(Summary = "Delete a supplier")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteSupplier(Guid id)
    {
        _logger.LogInformation("Deleting supplier: {Id}", id);
        var command = new DeleteSupplierCommand(id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Get supply category mappings (explicit + derived from past receiving notes) for all suppliers
    /// </summary>
    [HttpGet("supply-categories")]
    [SwaggerOperation(Summary = "Get supply category mappings for all suppliers")]
    public async Task<ActionResult<ApiResponse<List<SupplierCategoryMapping>>>> GetSupplyCategories(
        [FromServices] IApplicationDbContext db,
        CancellationToken ct = default)
    {
        await CategoryFileLock.WaitAsync(ct);
        List<SupplierCategoryMapping> stored;
        try
        {
            stored = await ReadMappingsAsync(ct);
        }
        finally
        {
            CategoryFileLock.Release();
        }

        // Also infer categories from ReceivingNotes -> StockLedgers -> ItemMaster -> Category
        var supplierIds = await db.Suppliers
            .Where(s => !s.IsDeleted)
            .Select(s => s.Id)
            .ToListAsync(ct);

        var noteCategories = await (
            from rn in db.ReceivingNotes.AsNoTracking()
            where !rn.IsDeleted
            join sl in db.StockLedgers.AsNoTracking() on rn.Id equals sl.ReferenceId
            where !sl.IsDeleted && sl.Item != null && sl.Item.Category != null
            select new
            {
                rn.SupplierId,
                CategoryName = sl.Item!.Category!.Name
            }).ToListAsync(ct);

        var derivedBySupplier = noteCategories
            .GroupBy(x => x.SupplierId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.CategoryName).Distinct().ToList());

        var result = new List<SupplierCategoryMapping>();
        foreach (var sid in supplierIds)
        {
            var match = stored.FirstOrDefault(x => x.SupplierId == sid);
            derivedBySupplier.TryGetValue(sid, out var derived);
            result.Add(new SupplierCategoryMapping
            {
                SupplierId = sid,
                PropertyTypeId = match?.PropertyTypeId,
                PropertyTypeName = match?.PropertyTypeName ?? string.Empty,
                PropertyCategoryId = match?.PropertyCategoryId ?? match?.CategoryId,
                PropertyCategoryName = !string.IsNullOrWhiteSpace(match?.PropertyCategoryName)
                    ? match!.PropertyCategoryName
                    : (match?.CategoryName ?? string.Empty),
                CategoryId = match?.CategoryId ?? match?.PropertyCategoryId,
                CategoryName = !string.IsNullOrWhiteSpace(match?.CategoryName)
                    ? match!.CategoryName
                    : (match?.PropertyCategoryName ?? string.Empty),
                DerivedCategories = derived ?? new List<string>()
            });
        }

        return Ok(ApiResponse<List<SupplierCategoryMapping>>.SuccessResponse(result));
    }

    /// <summary>
    /// Assign or update the supply PropertyType (required/broad) and PropertyCategory (optional/specific) for a supplier
    /// </summary>
    [HttpPut("{id:guid}/supply-category")]
    [Authorize(Roles = "Admin,Manager")]
    [SwaggerOperation(Summary = "Set supply PropertyType and PropertyCategory for a supplier")]
    public async Task<ActionResult<ApiResponse<SupplierCategoryMapping>>> SetSupplyCategory(
        Guid id,
        [FromBody] SetSupplierCategoryRequest request,
        [FromServices] IApplicationDbContext db,
        CancellationToken ct = default)
    {
        var exists = await db.Suppliers.AnyAsync(s => s.Id == id && !s.IsDeleted, ct);
        if (!exists)
            return NotFound(ApiResponse<object>.ErrorResponse("Supplier not found.", 404));

        string typeName = request.PropertyTypeName?.Trim() ?? string.Empty;
        if (request.PropertyTypeId.HasValue && string.IsNullOrWhiteSpace(typeName))
        {
            var pt = await db.PropertyTypes.AsNoTracking().FirstOrDefaultAsync(t => t.Id == request.PropertyTypeId.Value && !t.IsDeleted, ct);
            typeName = pt?.Name ?? string.Empty;
        }

        var effectiveCatId = request.PropertyCategoryId ?? request.CategoryId;
        string catName = !string.IsNullOrWhiteSpace(request.PropertyCategoryName)
            ? request.PropertyCategoryName.Trim()
            : (request.CategoryName?.Trim() ?? string.Empty);

        if (effectiveCatId.HasValue && string.IsNullOrWhiteSpace(catName))
        {
            var pCat = await db.PropertyCategories.AsNoTracking().FirstOrDefaultAsync(c => c.Id == effectiveCatId.Value && !c.IsDeleted, ct);
            if (pCat != null)
            {
                catName = pCat.Name;
            }
            else
            {
                var cat = await db.Categories.AsNoTracking().FirstOrDefaultAsync(c => c.Id == effectiveCatId.Value && !c.IsDeleted, ct);
                catName = cat?.Name ?? string.Empty;
            }
        }

        var mapping = new SupplierCategoryMapping
        {
            SupplierId = id,
            PropertyTypeId = request.PropertyTypeId,
            PropertyTypeName = typeName,
            PropertyCategoryId = effectiveCatId,
            PropertyCategoryName = catName,
            CategoryId = effectiveCatId,
            CategoryName = catName
        };

        await CategoryFileLock.WaitAsync(ct);
        try
        {
            var list = await ReadMappingsAsync(ct);
            list.RemoveAll(x => x.SupplierId == id);
            if (request.PropertyTypeId.HasValue || effectiveCatId.HasValue || !string.IsNullOrWhiteSpace(typeName) || !string.IsNullOrWhiteSpace(catName))
            {
                list.Add(mapping);
            }
            await WriteMappingsAsync(list, ct);
        }
        finally
        {
            CategoryFileLock.Release();
        }

        return Ok(ApiResponse<SupplierCategoryMapping>.SuccessResponse(mapping, "Supplier type and category saved."));
    }
}