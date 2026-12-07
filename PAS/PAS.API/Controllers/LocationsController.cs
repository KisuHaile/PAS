using Application.Features.PropertyManagement.Locations.Commands.CreateLocation;
using Application.Features.PropertyManagement.Locations.Commands.DeleteLocation;
using Application.Features.PropertyManagement.Locations.Commands.UpdateLocation;
using Application.Features.PropertyManagement.Locations.Dtos;
using Application.Features.PropertyManagement.Locations.Queries.GetLocationById;
using Application.Features.PropertyManagement.Locations.Queries.GetLocations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using PAS.API.Configurations;
using PAS.API.Models.Responses;
using Swashbuckle.AspNetCore.Annotations;
using System.Text.Json;

namespace PAS.API.Controllers;

[Authorize]
public class LocationsController : BaseApiController
{
    private static readonly SemaphoreSlim DetailsLock = new(1, 1);
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    private readonly ILogger<LocationsController> _logger;
    private readonly FileStorageSettings _fileStorage;

    public LocationsController(
        ILogger<LocationsController> logger,
        IOptions<FileStorageSettings> fileStorageOptions)
    {
        _logger = logger;
        _fileStorage = fileStorageOptions.Value;
    }

    public class LocationDetailMetadata
    {
        public Guid LocationId { get; set; }
        public string? ParentId { get; set; }
        public string Description { get; set; } = string.Empty;
        public string ContactPerson { get; set; } = string.Empty;
        public string Phone { get; set; } = string.Empty;
        public string Email { get; set; } = string.Empty;
        public string AddressLine1 { get; set; } = string.Empty;
        public string AddressLine2 { get; set; } = string.Empty;
        public string City { get; set; } = string.Empty;
        public string ZipCode { get; set; } = string.Empty;
        public string Latitude { get; set; } = string.Empty;
        public string Longitude { get; set; } = string.Empty;
        public int MaxCapacity { get; set; }
        public bool AllowStorage { get; set; } = true;
        public bool GenerateQR { get; set; } = true;
    }

    private string GetDetailsPath()
    {
        var baseDir = !string.IsNullOrWhiteSpace(_fileStorage.LocalPath)
            ? Path.GetFullPath(_fileStorage.LocalPath)
            : Path.Combine(AppContext.BaseDirectory, "App_Data");
        Directory.CreateDirectory(baseDir);
        return Path.Combine(baseDir, "location-details.json");
    }

    private async Task<List<LocationDetailMetadata>> ReadDetailsAsync(CancellationToken ct)
    {
        var path = GetDetailsPath();
        if (!System.IO.File.Exists(path))
            return new List<LocationDetailMetadata>();
        var json = await System.IO.File.ReadAllTextAsync(path, ct);
        if (string.IsNullOrWhiteSpace(json))
            return new List<LocationDetailMetadata>();
        return JsonSerializer.Deserialize<List<LocationDetailMetadata>>(json, JsonOpts)
               ?? new List<LocationDetailMetadata>();
    }

    private async Task WriteDetailsAsync(List<LocationDetailMetadata> items, CancellationToken ct)
    {
        var path = GetDetailsPath();
        var json = JsonSerializer.Serialize(items, JsonOpts);
        await System.IO.File.WriteAllTextAsync(path, json, ct);
    }

    /// <summary>
    /// Get all locations
    /// </summary>
    [HttpGet]
    [SwaggerOperation(Summary = "Get all locations")]
    [ProducesResponseType(typeof(ApiResponse<List<LocationDto>>), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApiResponse<List<LocationDto>>>> GetLocations(
        [FromQuery] string? locationType = null,
        [FromQuery] string? searchTerm = null)
    {
        var query = new GetLocationsQuery
        {
            LocationType = locationType,
            SearchTerm = searchTerm
        };

        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Get location by ID
    /// </summary>
    [HttpGet("{id}")]
    [SwaggerOperation(Summary = "Get location by ID")]
    [ProducesResponseType(typeof(ApiResponse<LocationDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ApiResponse<LocationDto>>> GetLocationById(Guid id)
    {
        var query = new GetLocationByIdQuery(id);
        var result = await Mediator.Send(query);
        return HandleResult(result);
    }

    /// <summary>
    /// Create a new location
    /// </summary>
    [HttpPost]
    [SwaggerOperation(Summary = "Create a new location")]
    [ProducesResponseType(typeof(ApiResponse<Guid>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ApiResponse<Guid>>> CreateLocation(CreateLocationCommand command)
    {
        _logger.LogInformation("Creating new location: {Name}", command.Name);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Update an existing location
    /// </summary>
    [HttpPut("{id}")]
    [SwaggerOperation(Summary = "Update an existing location")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateLocation(Guid id, UpdateLocationCommand command)
    {
        if (id != command.Id)
        {
            return BadRequest(ApiResponse<object>.ErrorResponse("ID mismatch", 400));
        }

        _logger.LogInformation("Updating location: {Id}", id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    /// <summary>
    /// Delete a location
    /// </summary>
    [HttpDelete("{id}")]
    [SwaggerOperation(Summary = "Delete a location")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ErrorResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteLocation(Guid id)
    {
        _logger.LogInformation("Deleting location: {Id}", id);
        var command = new DeleteLocationCommand(id);
        var result = await Mediator.Send(command);
        return HandleResult(result);
    }

    [HttpGet("details")]
    [SwaggerOperation(Summary = "Get extended location details (map coordinates, address, contact)")]
    public async Task<ActionResult<ApiResponse<List<LocationDetailMetadata>>>> GetAllDetails(CancellationToken ct = default)
    {
        await DetailsLock.WaitAsync(ct);
        try
        {
            var items = await ReadDetailsAsync(ct);
            return Ok(ApiResponse<List<LocationDetailMetadata>>.SuccessResponse(items));
        }
        finally
        {
            DetailsLock.Release();
        }
    }

    [HttpPut("{id:guid}/details")]
    [SwaggerOperation(Summary = "Save extended location details (map coordinates, address, contact)")]
    public async Task<ActionResult<ApiResponse<LocationDetailMetadata>>> SaveDetails(
        Guid id,
        [FromBody] LocationDetailMetadata payload,
        CancellationToken ct = default)
    {
        payload.LocationId = id;
        await DetailsLock.WaitAsync(ct);
        try
        {
            var items = await ReadDetailsAsync(ct);
            items.RemoveAll(x => x.LocationId == id);
            items.Add(payload);
            await WriteDetailsAsync(items, ct);
        }
        finally
        {
            DetailsLock.Release();
        }

        return Ok(ApiResponse<LocationDetailMetadata>.SuccessResponse(payload, "Location map & address details saved."));
    }
}