using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Application.Common.Interfaces;
using Application.Common.Models;
using Domain.Common;
using Domain.Disposal;
using Domain.Storage;
using MediatR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Application.Features.Disposal.Commands.ApproveDisposal;

public class ApproveDisposalCommandHandler : IRequestHandler<ApproveDisposalCommand, Result>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;
    private readonly ILogger<ApproveDisposalCommandHandler> _logger;

    public ApproveDisposalCommandHandler(
        IApplicationDbContext context,
        ICurrentUserService currentUser,
        ILogger<ApproveDisposalCommandHandler> logger)
    {
        _context = context;
        _currentUser = currentUser;
        _logger = logger;
    }

    public async Task<Result> Handle(ApproveDisposalCommand request, CancellationToken cancellationToken)
    {
        if (!_currentUser.UserGuid.HasValue)
        {
            return Result.Failure("Current user not found.");
        }

        var currentUserId = _currentUser.UserGuid.Value;

        var record = await _context.DisposalRecords
            .Include(d => d.Item)
            .FirstOrDefaultAsync(d => d.Id == request.Id && !d.IsDeleted, cancellationToken);

        if (record == null)
        {
            return Result.Failure("Disposal record not found.");
        }

        // Determine if pending: status is null or "Pending", and no DISPOSED ledger exists
        var hasDisposedLedger = await _context.StockLedgers
            .AnyAsync(l => l.ReferenceId == record.Id && l.TransactionType == "DISPOSED", cancellationToken);

        var isPending = (string.IsNullOrWhiteSpace(record.Status) || record.Status.Equals("Pending", StringComparison.OrdinalIgnoreCase)) && !hasDisposedLedger;

        if (!isPending)
        {
            return Result.Failure("This disposal request has already been decided");
        }

        // Segregation of duties: user cannot approve or reject their own disposal request
        if (record.DisposedById == currentUserId)
        {
            return Result.Failure("You cannot approve or reject your own disposal request.");
        }

        if (request.IsApproved)
        {
            record.Approve(currentUserId, request.Remarks, request.ActualValue);
            record.Status = "Approved";
            _context.DisposalRecords.Update(record);

            // Update stock ledger entries: DISPOSAL_PENDING -> DISPOSED
            var pendingLedgers = await _context.StockLedgers
                .Where(l => l.ReferenceId == record.Id && l.TransactionType == "DISPOSAL_PENDING")
                .ToListAsync(cancellationToken);

            foreach (var ledger in pendingLedgers)
            {
                typeof(StockLedger).GetProperty(nameof(StockLedger.TransactionType))
                    ?.SetValue(ledger, "DISPOSED");

                // Update physical inventory stock quantity for this item at the shelf
                var inventoryStock = await _context.InventoryStocks
                    .FirstOrDefaultAsync(s => s.ItemId == record.ItemId && s.ShelfId == ledger.ShelfId && !s.IsDeleted, cancellationToken);

                if (inventoryStock != null)
                {
                    var newQty = Math.Max(0, inventoryStock.CurrentQuantity - record.Quantity);
                    typeof(InventoryStock).GetProperty(nameof(InventoryStock.CurrentQuantity))
                        ?.SetValue(inventoryStock, newQty);
                    inventoryStock.MarkUpdated();
                }
            }
        }
        else
        {
            if (string.IsNullOrWhiteSpace(request.Remarks))
            {
                return Result.Failure("Remarks are required when rejecting a disposal request.");
            }

            record.Reject(currentUserId, request.Remarks);
            record.Status = "Rejected";
            _context.DisposalRecords.Update(record);

            // Revert the pending ledger entry: mark as DISPOSAL_REJECTED and set QuantityChange to 0
            var pendingLedgers = await _context.StockLedgers
                .Where(l => l.ReferenceId == record.Id && l.TransactionType == "DISPOSAL_PENDING")
                .ToListAsync(cancellationToken);

            foreach (var ledger in pendingLedgers)
            {
                typeof(StockLedger).GetProperty(nameof(StockLedger.TransactionType))
                    ?.SetValue(ledger, "DISPOSAL_REJECTED");
                typeof(StockLedger).GetProperty(nameof(StockLedger.QuantityChange))
                    ?.SetValue(ledger, 0);
            }
        }

        // Notify the creator of the disposal request
        var notificationMessage = request.IsApproved
            ? $"Your disposal request #{record.Id} has been approved."
            : $"Your disposal request #{record.Id} has been rejected. Reason: {request.Remarks}";

        var notification = new Notification(record.DisposedById, notificationMessage);
        _context.Notifications.Add(notification);

        await _context.SaveChangesAsync(cancellationToken);

        // Audit log written after successful save, wrapped in try/catch
        try
        {
            var auditAction = request.IsApproved ? "APPROVE" : "REJECT";
            var auditTrail = new AuditTrail(
                currentUserId,
                auditAction,
                nameof(Domain.Disposal.DisposalRecord),
                record.Id);

            _context.AuditTrails.Add(auditTrail);
            await _context.SaveChangesAsync(cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to write audit trail for disposal {DisposalId} action {Action}", record.Id, request.IsApproved ? "APPROVE" : "REJECT");
        }

        return Result.Success();
    }
}
