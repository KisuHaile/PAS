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
using MediatR;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Persistence.Identity;

namespace Application.Features.Disposal.Queries.GetDisposalRecordById;

[Authorize(Permissions = Permissions.Disposal.View)]
public record GetDisposalRecordByIdQuery(Guid Id) : IRequest<Result<DisposalRecordDetailDto>>;

public class GetDisposalRecordByIdQueryHandler : IRequestHandler<GetDisposalRecordByIdQuery, Result<DisposalRecordDetailDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;
    private readonly UserManager<ApplicationUser> _userManager;

    public GetDisposalRecordByIdQueryHandler(
        IApplicationDbContext context,
        IMapper mapper,
        UserManager<ApplicationUser> userManager)
    {
        _context = context;
        _mapper = mapper;
        _userManager = userManager;
    }

    public async Task<Result<DisposalRecordDetailDto>> Handle(GetDisposalRecordByIdQuery request, CancellationToken cancellationToken)
    {
        var entity = await _context.DisposalRecords
            .Include(d => d.Item)
            .AsNoTracking()
            .FirstOrDefaultAsync(d => d.Id == request.Id && !d.IsDeleted, cancellationToken);

        if (entity == null)
            return Result<DisposalRecordDetailDto>.Failure("Disposal record not found.");

        var dto = _mapper.Map<DisposalRecordDetailDto>(entity);

        // Compute status (considering legacy DISPOSED ledger rows)
        var hasDisposedLedger = await _context.StockLedgers
            .AnyAsync(l => l.ReferenceId == entity.Id && l.TransactionType == "DISPOSED", cancellationToken);

        if (hasDisposedLedger)
        {
            dto.Status = "Approved";
        }
        else if (string.IsNullOrWhiteSpace(entity.Status))
        {
            dto.Status = "Pending";
        }
        else
        {
            dto.Status = entity.Status;
        }

        // Estimated value using real UnitPrice
        var unitPrice = entity.Item?.UnitPrice ?? 0m;
        dto.EstimatedValue = unitPrice * entity.Quantity;

        // Available stock for this item
        var availableStock = await _context.InventoryStocks
            .Where(s => s.ItemId == entity.ItemId && !s.IsDeleted)
            .SumAsync(s => s.CurrentQuantity - s.ReservedQuantity, cancellationToken);

        // Fill Items
        dto.Items = new List<DisposalItemDetailDto>
        {
            new DisposalItemDetailDto
            {
                ItemId = entity.ItemId,
                ItemName = entity.Item?.ItemName ?? string.Empty,
                SKU = entity.Item?.SKU ?? string.Empty,
                Quantity = entity.Quantity,
                AvailableStock = availableStock,
                UnitCost = unitPrice,
                Reason = entity.Reason
            }
        };

        // Load AuditTrails for DisposalRecord
        var auditTrails = await _context.AuditTrails
            .Where(a => a.EntityName == "DisposalRecord" && a.EntityId == entity.Id && !a.IsDeleted)
            .OrderByDescending(a => a.ActionDate)
            .ToListAsync(cancellationToken);

        // Collect all user IDs to resolve usernames/full names
        var userGuids = new List<Guid> { entity.DisposedById };
        if (entity.ApprovedById.HasValue)
        {
            userGuids.Add(entity.ApprovedById.Value);
        }
        userGuids.AddRange(auditTrails.Select(a => a.UserId).Where(id => id != Guid.Empty));
        userGuids = userGuids.Distinct().ToList();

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

        // Resolve DisposedByName and metadata
        var disposedByName = userMap.TryGetValue(entity.DisposedById.ToString(), out var dispName) ? dispName : "Unknown";
        dto.DisposedByName = disposedByName;
        dto.CreatedBy = disposedByName;
        dto.CreatedAt = entity.CreatedAt;
        dto.UpdatedAt = entity.UpdatedAt;

        // Resolve ApprovedByName
        var approvedByName = entity.ApprovedById.HasValue && userMap.TryGetValue(entity.ApprovedById.Value.ToString(), out var appName)
            ? appName
            : string.Empty;
        dto.ApprovedByName = approvedByName;

        // Fill AuditHistory
        dto.AuditHistory = auditTrails.Select(a => new DisposalAuditDto
        {
            Date = a.ActionDate,
            Action = a.Action,
            PerformedBy = a.UserId == Guid.Empty
                ? "System"
                : (userMap.TryGetValue(a.UserId.ToString(), out var uName) ? uName : "Unknown"),
            Remarks = string.Empty
        }).ToList();

        // Fill Approval
        dto.Approval = new DisposalApprovalDto
        {
            ApprovedById = entity.ApprovedById,
            ApprovedByName = approvedByName,
            ApprovedDate = entity.ApprovedDate,
            Remarks = entity.ApprovalRemarks ?? string.Empty,
            Status = dto.Status
        };

        return Result<DisposalRecordDetailDto>.Success(dto);
    }
}
