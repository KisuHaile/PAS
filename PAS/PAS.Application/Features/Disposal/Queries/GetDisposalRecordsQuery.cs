using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Application.Common.Interfaces;
using Application.Common.Models;
using Application.Common.Security;
using Application.Features.Disposal.Dtos;
using AutoMapper;
using AutoMapper.QueryableExtensions;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Persistence.Identity;

namespace Application.Features.Disposal.Queries.GetDisposalRecords;

[Authorize(Permissions = Permissions.Disposal.View)]
public record GetDisposalRecordsQuery : IRequest<Result<PaginatedList<DisposalRecordDto>>>
{
    public string? Status { get; init; }
    public Guid? ItemId { get; init; }
    public Guid? DisposedBy { get; init; }
    public DateTime? FromDate { get; init; }
    public DateTime? ToDate { get; init; }
    public string? SearchTerm { get; init; }
    public int PageNumber { get; init; } = 1;
    public int PageSize { get; init; } = 10;
}

public class GetDisposalRecordsHandler : IRequestHandler<GetDisposalRecordsQuery, Result<PaginatedList<DisposalRecordDto>>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;
    private readonly UserManager<ApplicationUser> _userManager;

    public GetDisposalRecordsHandler(
        IApplicationDbContext context,
        IMapper mapper,
        UserManager<ApplicationUser> userManager)
    {
        _context = context;
        _mapper = mapper;
        _userManager = userManager;
    }

    public async Task<Result<PaginatedList<DisposalRecordDto>>> Handle(GetDisposalRecordsQuery request, CancellationToken cancellationToken)
    {
        var query = _context.DisposalRecords
            .Include(d => d.Item)
            .Where(d => !d.IsDeleted)
            .AsNoTracking();

        if (!string.IsNullOrWhiteSpace(request.Status) && !request.Status.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            if (request.Status.Equals("Approved", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(d => d.Status == "Approved" ||
                    (d.Status == null && _context.StockLedgers.Any(l => l.ReferenceId == d.Id && l.TransactionType == "DISPOSED")));
            }
            else if (request.Status.Equals("Rejected", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(d => d.Status == "Rejected");
            }
            else if (request.Status.Equals("Pending", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(d => (d.Status == "Pending" || d.Status == null) &&
                    !_context.StockLedgers.Any(l => l.ReferenceId == d.Id && l.TransactionType == "DISPOSED"));
            }
            else
            {
                query = query.Where(d => d.Status == request.Status);
            }
        }

        if (request.ItemId.HasValue)
        {
            query = query.Where(d => d.ItemId == request.ItemId);
        }

        if (request.DisposedBy.HasValue)
        {
            query = query.Where(d => d.DisposedById == request.DisposedBy);
        }

        if (request.FromDate.HasValue)
        {
            query = query.Where(d => d.DisposalDate >= request.FromDate);
        }

        if (request.ToDate.HasValue)
        {
            query = query.Where(d => d.DisposalDate <= request.ToDate);
        }

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            var search = request.SearchTerm.Trim();
            query = query.Where(d => (d.Item != null && (d.Item.ItemName.Contains(search) || d.Item.SKU.Contains(search))) ||
                                    d.Reason.Contains(search));
        }

        var pageNumber = request.PageNumber < 1 ? 1 : request.PageNumber;
        var pageSize = request.PageSize < 1 ? 10 : request.PageSize;

        var paginatedRecords = await query
            .OrderByDescending(d => d.DisposalDate)
            .ProjectTo<DisposalRecordDto>(_mapper.ConfigurationProvider)
            .PaginatedListAsync(pageNumber, pageSize);

        if (paginatedRecords.Items.Any())
        {
            var recordIds = paginatedRecords.Items.Select(r => r.Id).ToList();

            // Batched check for legacy DISPOSED ledger rows
            var disposedRecordIds = await _context.StockLedgers
                .Where(l => recordIds.Contains(l.ReferenceId) && l.TransactionType == "DISPOSED")
                .Select(l => l.ReferenceId)
                .Distinct()
                .ToListAsync(cancellationToken);

            var disposedSet = new HashSet<Guid>(disposedRecordIds);

            // Batched retrieval of real UnitPrice from ItemMaster for estimated value
            var itemIds = paginatedRecords.Items.Select(r => r.ItemId).Distinct().ToList();
            var itemPrices = await _context.ItemMasters
                .Where(i => itemIds.Contains(i.Id))
                .Select(i => new { i.Id, i.UnitPrice })
                .ToDictionaryAsync(i => i.Id, i => i.UnitPrice, cancellationToken);

            // Resolve usernames/fullnames for DisposedBy and ApprovedById
            var userGuids = paginatedRecords.Items
                .Select(r => r.DisposedBy)
                .Concat(paginatedRecords.Items.Where(r => r.ApprovedById.HasValue).Select(r => r.ApprovedById!.Value))
                .Where(id => id != Guid.Empty)
                .Distinct()
                .ToList();

            var userMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            if (userGuids.Any())
            {
                var userIds = userGuids.Select(id => id.ToString()).ToList();
                var users = await _userManager.Users
                    .Where(u => userIds.Contains(u.Id))
                    .Select(u => new { u.Id, u.UserName, u.FullName })
                    .ToListAsync(cancellationToken);

                userMap = users.ToDictionary(
                    u => u.Id,
                    u => !string.IsNullOrWhiteSpace(u.FullName) ? u.FullName : (!string.IsNullOrWhiteSpace(u.UserName) ? u.UserName : "System"),
                    StringComparer.OrdinalIgnoreCase);
            }

            foreach (var record in paginatedRecords.Items)
            {
                // Status calculation
                if (disposedSet.Contains(record.Id))
                {
                    record.Status = "Approved";
                }
                else if (string.IsNullOrWhiteSpace(record.Status))
                {
                    record.Status = "Pending";
                }
                else if (record.Status.Equals("Approved", StringComparison.OrdinalIgnoreCase))
                {
                    record.Status = "Approved";
                }
                else if (record.Status.Equals("Rejected", StringComparison.OrdinalIgnoreCase))
                {
                    record.Status = "Rejected";
                }
                else if (record.Status.Equals("Pending", StringComparison.OrdinalIgnoreCase))
                {
                    record.Status = "Pending";
                }

                // Estimated value from real UnitPrice * Quantity
                var unitPrice = itemPrices.GetValueOrDefault(record.ItemId, 0m);
                record.EstimatedValue = unitPrice * record.Quantity;

                // Resolve names
                if (userMap.TryGetValue(record.DisposedBy.ToString(), out var disposedName))
                {
                    record.DisposedByName = disposedName;
                }
                else
                {
                    record.DisposedByName = "Unknown";
                }

                if (record.ApprovedById.HasValue)
                {
                    if (userMap.TryGetValue(record.ApprovedById.Value.ToString(), out var approvedName))
                    {
                        record.ApprovedByName = approvedName;
                    }
                    else
                    {
                        record.ApprovedByName = "Unknown";
                    }
                }
            }
        }

        return Result<PaginatedList<DisposalRecordDto>>.Success(paginatedRecords);
    }
}
