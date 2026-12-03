using Application.Common.Security;
using Application.Features.Receiving.Inspections.Dtos;
using AutoMapper;
using AutoMapper.QueryableExtensions;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Persistence.Identity;

namespace Application.Features.Receiving.Inspections.Queries.GetInspections;

[Authorize(Permissions = $"{Permissions.Receiving.View},{Application.Constants.Permissions.Receiving.ViewInspections}")]
public record GetInspectionsQuery : IRequest<Result<PaginatedList<InspectionDto>>>
{
    public Guid? ReceivingNoteId { get; init; }
    public bool? IsPassed { get; init; }
    public Guid? InspectorId { get; init; }
    public DateTime? FromDate { get; init; }
    public DateTime? ToDate { get; init; }
    public string? SearchTerm { get; init; }
    public int PageNumber { get; init; } = 1;
    public int PageSize { get; init; } = 10;
}

public class GetInspectionsHandler : IRequestHandler<GetInspectionsQuery, Result<PaginatedList<InspectionDto>>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;
    private readonly UserManager<ApplicationUser> _userManager;

    public GetInspectionsHandler(
        IApplicationDbContext context,
        IMapper mapper,
        UserManager<ApplicationUser> userManager)
    {
        _context = context;
        _mapper = mapper;
        _userManager = userManager;
    }

    public async Task<Result<PaginatedList<InspectionDto>>> Handle(GetInspectionsQuery request, CancellationToken cancellationToken)
    {
        var query = _context.InspectionLogs
            .Include(i => i.ReceivingNote)
                .ThenInclude(r => r.Supplier)
            .Where(i => !i.IsDeleted)
            .AsNoTracking();

        if (request.ReceivingNoteId.HasValue)
        {
            query = query.Where(i => i.ReceivingNoteId == request.ReceivingNoteId);
        }

        if (request.IsPassed.HasValue)
        {
            query = query.Where(i => i.IsPassed == request.IsPassed);
        }

        if (request.InspectorId.HasValue)
        {
            query = query.Where(i => i.InspectorId == request.InspectorId);
        }

        if (request.FromDate.HasValue)
        {
            query = query.Where(i => i.InspectionDate >= request.FromDate);
        }

        if (request.ToDate.HasValue)
        {
            query = query.Where(i => i.InspectionDate <= request.ToDate);
        }

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            var search = request.SearchTerm.Trim();
            query = query.Where(i =>
                (i.ReceivingNote != null && i.ReceivingNote.GRNNumber.Contains(search)) ||
                (i.ReceivingNote != null && i.ReceivingNote.Supplier != null && i.ReceivingNote.Supplier.SupplierName.Contains(search)) ||
                i.DeviationNotes.Contains(search));
        }

        var paginatedInspections = await query
            .OrderByDescending(i => i.InspectionDate)
            .ProjectTo<InspectionDto>(_mapper.ConfigurationProvider)
            .PaginatedListAsync(request.PageNumber, request.PageSize);

        // Resolve inspector user names
        var inspectorGuids = paginatedInspections.Items
            .Select(i => i.InspectorId)
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToList();

        var inspectorMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (inspectorGuids.Any())
        {
            var userIds = inspectorGuids.Select(id => id.ToString()).ToList();
            var users = await _userManager.Users
                .Where(u => userIds.Contains(u.Id))
                .Select(u => new { u.Id, u.UserName, u.FullName })
                .ToListAsync(cancellationToken);

            inspectorMap = users.ToDictionary(
                u => u.Id,
                u => !string.IsNullOrWhiteSpace(u.FullName) ? u.FullName : (!string.IsNullOrWhiteSpace(u.UserName) ? u.UserName : "System"),
                StringComparer.OrdinalIgnoreCase);
        }

        // Populate inspection items and inspector names for each inspection
        foreach (var inspection in paginatedInspections.Items)
        {
            if (inspectorMap.TryGetValue(inspection.InspectorId.ToString(), out var inspectorName))
            {
                inspection.InspectorName = inspectorName;
            }
            else
            {
                inspection.InspectorName = "Inspector";
            }

            var items = await _context.StockLedgers
                .Include(l => l.Item)
                .Where(l => l.ReferenceId == inspection.Id &&
                           (l.TransactionType == "INSPECTED_ACCEPTED" || l.TransactionType == "INSPECTED_REJECTED"))
                .GroupBy(l => l.ItemId)
                .Select(g => new InspectionItemDto
                {
                    ItemId = g.Key,
                    ItemName = g.First().Item.ItemName,
                    SKU = g.First().Item.SKU,
                    AcceptedQuantity = g.Where(l => l.TransactionType == "INSPECTED_ACCEPTED").Sum(l => l.QuantityChange),
                    RejectedQuantity = g.Where(l => l.TransactionType == "INSPECTED_REJECTED").Sum(l => Math.Abs(l.QuantityChange)),
                    InspectedQuantity = g.Where(l => l.TransactionType == "INSPECTED_ACCEPTED").Sum(l => l.QuantityChange) + g.Where(l => l.TransactionType == "INSPECTED_REJECTED").Sum(l => Math.Abs(l.QuantityChange)),
                    ReceivedQuantity = g.Where(l => l.TransactionType == "INSPECTED_ACCEPTED").Sum(l => l.QuantityChange) + g.Where(l => l.TransactionType == "INSPECTED_REJECTED").Sum(l => Math.Abs(l.QuantityChange)),
                    IsPassed = !g.Any(l => l.TransactionType == "INSPECTED_REJECTED")
                })
                .ToListAsync(cancellationToken);

            inspection.Items = items;
            inspection.ReceivedQuantity = items.Sum(i => i.AcceptedQuantity + i.RejectedQuantity);
        }

        return Result<PaginatedList<InspectionDto>>.Success(paginatedInspections);
    }
}