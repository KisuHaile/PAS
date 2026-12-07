using Application.Common.Interfaces;
using Application.Events;
using Domain.Catalog;
using Domain.Common;
using Domain.Disposal;
using Domain.PropertyManagement;
using Domain.Receiving;
using Domain.Requisition;
using Domain.Storage;
using Domain.TransferReturn;
using Domain.Users;
using Domain.Workflow;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.DependencyInjection;
using Persistence.Identity;

namespace PAS.API.Hubs;

/// <summary>
/// Broadcasts domain entity changes across all PAS modules
/// (Property Management, User Management, Requisitions, Receiving, Locations & Assets, Storage, Disposal & Transfers)
/// over SignalR so connected clients (dashboards, lists, catalogs, reports) stay synchronized in real time.
/// </summary>
public class EntityChangeNotificationHandler :
    INotificationHandler<EntityCreatedEvent<Property>>,
    INotificationHandler<EntityUpdatedEvent<Property>>,
    INotificationHandler<EntityDeletedEvent<Property>>,
    INotificationHandler<EntityCreatedEvent<ItemMaster>>,
    INotificationHandler<EntityUpdatedEvent<ItemMaster>>,
    INotificationHandler<EntityDeletedEvent<ItemMaster>>,
    INotificationHandler<EntityCreatedEvent<Category>>,
    INotificationHandler<EntityUpdatedEvent<Category>>,
    INotificationHandler<EntityDeletedEvent<Category>>,
    INotificationHandler<EntityCreatedEvent<InventoryStock>>,
    INotificationHandler<EntityUpdatedEvent<InventoryStock>>,
    INotificationHandler<EntityCreatedEvent<PropertyLocation>>,
    INotificationHandler<EntityUpdatedEvent<PropertyLocation>>,
    INotificationHandler<EntityDeletedEvent<PropertyLocation>>,
    INotificationHandler<EntityCreatedEvent<SafetyBox>>,
    INotificationHandler<EntityUpdatedEvent<SafetyBox>>,
    INotificationHandler<EntityDeletedEvent<SafetyBox>>,
    INotificationHandler<EntityCreatedEvent<ShelfLocation>>,
    INotificationHandler<EntityUpdatedEvent<ShelfLocation>>,
    INotificationHandler<EntityDeletedEvent<ShelfLocation>>,
    INotificationHandler<EntityCreatedEvent<Warehouse>>,
    INotificationHandler<EntityUpdatedEvent<Warehouse>>,
    INotificationHandler<EntityDeletedEvent<Warehouse>>,
    INotificationHandler<EntityCreatedEvent<PropertyType>>,
    INotificationHandler<EntityUpdatedEvent<PropertyType>>,
    INotificationHandler<EntityDeletedEvent<PropertyType>>,
    INotificationHandler<EntityCreatedEvent<PropertyCategory>>,
    INotificationHandler<EntityUpdatedEvent<PropertyCategory>>,
    INotificationHandler<EntityDeletedEvent<PropertyCategory>>,
    INotificationHandler<EntityCreatedEvent<Employee>>,
    INotificationHandler<EntityUpdatedEvent<Employee>>,
    INotificationHandler<EntityDeletedEvent<Employee>>,
    INotificationHandler<EntityCreatedEvent<ServiceRequest>>,
    INotificationHandler<EntityUpdatedEvent<ServiceRequest>>,
    INotificationHandler<EntityDeletedEvent<ServiceRequest>>,
    INotificationHandler<EntityCreatedEvent<StoreIssueVoucher>>,
    INotificationHandler<EntityUpdatedEvent<StoreIssueVoucher>>,
    INotificationHandler<EntityCreatedEvent<ReceivingNote>>,
    INotificationHandler<EntityUpdatedEvent<ReceivingNote>>,
    INotificationHandler<EntityCreatedEvent<InspectionLog>>,
    INotificationHandler<EntityCreatedEvent<Supplier>>,
    INotificationHandler<EntityUpdatedEvent<Supplier>>,
    INotificationHandler<EntityDeletedEvent<Supplier>>,
    INotificationHandler<EntityCreatedEvent<TransferRecord>>,
    INotificationHandler<EntityCreatedEvent<ReturnMaterialRequestNote>>,
    INotificationHandler<EntityCreatedEvent<DisposalRecord>>,
    INotificationHandler<EntityCreatedEvent<ApprovalWorkflow>>,
    INotificationHandler<EntityUpdatedEvent<ApprovalWorkflow>>,
    INotificationHandler<EntityDeletedEvent<ApprovalWorkflow>>,
    INotificationHandler<EntityCreatedEvent<Approver>>,
    INotificationHandler<EntityDeletedEvent<Approver>>
{
    private readonly IHubContext<NotificationHub> _hubContext;
    private readonly ILogger<EntityChangeNotificationHandler> _logger;
    private readonly IServiceScopeFactory _scopeFactory;

    public EntityChangeNotificationHandler(
        IHubContext<NotificationHub> hubContext,
        ILogger<EntityChangeNotificationHandler> logger,
        IServiceScopeFactory scopeFactory)
    {
        _hubContext = hubContext;
        _logger = logger;
        _scopeFactory = scopeFactory;
    }

    // Properties
    public Task Handle(EntityCreatedEvent<Property> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Property", "created", notification.Entity.Id,
            $"Property '{notification.Entity.Name}' ({notification.Entity.TagNumber}) was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<Property> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Property", "updated", notification.Entity.Id,
            $"Property '{notification.Entity.Name}' was updated.", cancellationToken);

    public Task Handle(EntityDeletedEvent<Property> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Property", "deleted", notification.Entity.Id,
            $"Property '{notification.Entity.Name}' was removed.", cancellationToken);

    // Item Catalog & Categories
    public Task Handle(EntityCreatedEvent<ItemMaster> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ItemMaster", "created", notification.Entity.Id,
            $"Item '{notification.Entity.ItemName}' ({notification.Entity.SKU}) was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<ItemMaster> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ItemMaster", "updated", notification.Entity.Id,
            $"Item '{notification.Entity.ItemName}' was updated.", cancellationToken);

    public Task Handle(EntityDeletedEvent<ItemMaster> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ItemMaster", "deleted", notification.Entity.Id,
            $"Item '{notification.Entity.ItemName}' was removed.", cancellationToken);

    public Task Handle(EntityCreatedEvent<Category> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Category", "created", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityUpdatedEvent<Category> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Category", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<Category> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Category", "deleted", notification.Entity.Id, null, cancellationToken);

    // Inventory & Storage
    public Task Handle(EntityCreatedEvent<InventoryStock> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("InventoryStock", "created", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityUpdatedEvent<InventoryStock> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("InventoryStock", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityCreatedEvent<ShelfLocation> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ShelfLocation", "created", notification.Entity.Id,
            $"Shelf '{notification.Entity.Aisle}-{notification.Entity.Rack}-{notification.Entity.ShelfNumber}' was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<ShelfLocation> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ShelfLocation", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<ShelfLocation> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ShelfLocation", "deleted", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityCreatedEvent<Warehouse> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Warehouse", "created", notification.Entity.Id,
            $"Warehouse '{notification.Entity.WarehouseName}' was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<Warehouse> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Warehouse", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<Warehouse> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Warehouse", "deleted", notification.Entity.Id, null, cancellationToken);

    // Locations & Safety Boxes
    public Task Handle(EntityCreatedEvent<PropertyLocation> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Location", "created", notification.Entity.Id,
            $"Location '{notification.Entity.Name}' was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<PropertyLocation> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Location", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<PropertyLocation> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Location", "deleted", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityCreatedEvent<SafetyBox> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("SafetyBox", "created", notification.Entity.Id,
            $"Safety box '{notification.Entity.BoxNumber}' was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<SafetyBox> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("SafetyBox", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<SafetyBox> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("SafetyBox", "deleted", notification.Entity.Id, null, cancellationToken);

    // Property Types & Categories
    public Task Handle(EntityCreatedEvent<PropertyType> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("PropertyType", "created", notification.Entity.Id,
            $"Property type '{notification.Entity.Name}' was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<PropertyType> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("PropertyType", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<PropertyType> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("PropertyType", "deleted", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityCreatedEvent<PropertyCategory> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("PropertyCategory", "created", notification.Entity.Id,
            $"Property category '{notification.Entity.Name}' was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<PropertyCategory> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("PropertyCategory", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<PropertyCategory> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("PropertyCategory", "deleted", notification.Entity.Id, null, cancellationToken);

    // Employees
    public Task Handle(EntityCreatedEvent<Employee> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Employee", "created", notification.Entity.Id,
            $"Employee '{notification.Entity.FullName}' ({notification.Entity.EmployeeCode}) was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<Employee> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Employee", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<Employee> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Employee", "deleted", notification.Entity.Id, null, cancellationToken);

    // Requisitions & SIVs
    public Task Handle(EntityCreatedEvent<ServiceRequest> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ServiceRequest", "created", notification.Entity.Id,
            $"Service request '{notification.Entity.SRNumber}' was submitted.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<ServiceRequest> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ServiceRequest", "updated", notification.Entity.Id,
            $"Service request '{notification.Entity.SRNumber}' status changed to {notification.Entity.Status}.", cancellationToken);

    public Task Handle(EntityDeletedEvent<ServiceRequest> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ServiceRequest", "deleted", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityCreatedEvent<StoreIssueVoucher> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("StoreIssueVoucher", "created", notification.Entity.Id,
            $"Store Issue Voucher '{notification.Entity.SIVNumber}' was created.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<StoreIssueVoucher> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("StoreIssueVoucher", "updated", notification.Entity.Id,
            $"Store Issue Voucher '{notification.Entity.SIVNumber}' was updated.", cancellationToken);

    // Receiving, Inspections & Suppliers
    public Task Handle(EntityCreatedEvent<ReceivingNote> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ReceivingNote", "created", notification.Entity.Id,
            $"Receiving note '{notification.Entity.GRNNumber}' was created.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<ReceivingNote> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ReceivingNote", "updated", notification.Entity.Id,
            $"Receiving note '{notification.Entity.GRNNumber}' was updated ({notification.Entity.Status}).", cancellationToken);

    public Task Handle(EntityCreatedEvent<InspectionLog> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Inspection", "created", notification.Entity.Id,
            "Quality inspection completed.", cancellationToken);

    public Task Handle(EntityCreatedEvent<Supplier> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Supplier", "created", notification.Entity.Id,
            $"Supplier '{notification.Entity.SupplierName}' was added.", cancellationToken);

    public Task Handle(EntityUpdatedEvent<Supplier> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Supplier", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<Supplier> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Supplier", "deleted", notification.Entity.Id, null, cancellationToken);

    // Transfers, Returns & Disposals
    public Task Handle(EntityCreatedEvent<TransferRecord> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("TransferRecord", "created", notification.Entity.Id,
            $"Transfer '{notification.Entity.TransferNumber}' was recorded.", cancellationToken);

    public Task Handle(EntityCreatedEvent<ReturnMaterialRequestNote> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("ReturnRequest", "created", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityCreatedEvent<DisposalRecord> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("DisposalRecord", "created", notification.Entity.Id,
            "Disposal record was created.", cancellationToken);

    // Workflows
    public Task Handle(EntityCreatedEvent<ApprovalWorkflow> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Workflow", "created", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityUpdatedEvent<ApprovalWorkflow> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Workflow", "updated", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<ApprovalWorkflow> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Workflow", "deleted", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityCreatedEvent<Approver> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Approver", "created", notification.Entity.Id, null, cancellationToken);

    public Task Handle(EntityDeletedEvent<Approver> notification, CancellationToken cancellationToken) =>
        BroadcastAsync("Approver", "deleted", notification.Entity.Id, null, cancellationToken);

    private async Task BroadcastAsync(
        string entityType,
        string action,
        Guid entityId,
        string? message,
        CancellationToken cancellationToken)
    {
        try
        {
            await _hubContext.Clients.All.SendAsync("EntityChanged", new
            {
                EntityType = entityType,
                Action = action,
                EntityId = entityId,
                Timestamp = DateTime.UtcNow
            }, cancellationToken);

            if (!string.IsNullOrWhiteSpace(message))
            {
                var notificationId = await PersistNotificationsAsync(message, cancellationToken);

                await _hubContext.Clients.All.SendAsync("ReceiveNotification", new
                {
                    Id = notificationId ?? Guid.NewGuid(),
                    Message = message,
                    Type = "info",
                    SentDate = DateTime.UtcNow
                }, cancellationToken);
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to broadcast SignalR EntityChanged for {EntityType} {Action}", entityType, action);
        }
    }

    private async Task<Guid?> PersistNotificationsAsync(string message, CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = _scopeFactory.CreateAsyncScope();
            var context = scope.ServiceProvider.GetRequiredService<IApplicationDbContext>();
            var currentUser = scope.ServiceProvider.GetService<ICurrentUserService>();
            var userManager = scope.ServiceProvider.GetService<UserManager<ApplicationUser>>();

            var recipientIds = new HashSet<Guid>();
            if (currentUser?.UserGuid is Guid actorId && actorId != Guid.Empty)
            {
                recipientIds.Add(actorId);
            }

            if (userManager != null)
            {
                var admins = await userManager.GetUsersInRoleAsync("Admin");
                foreach (var admin in admins)
                {
                    if (admin.IsActive && Guid.TryParse(admin.Id, out var adminGuid))
                    {
                        recipientIds.Add(adminGuid);
                    }
                }
            }

            if (recipientIds.Count == 0)
            {
                return null;
            }

            Guid? actorNotifId = null;
            foreach (var recipientId in recipientIds)
            {
                var notif = new Notification(recipientId, message);
                context.Notifications.Add(notif);
                if (currentUser?.UserGuid == recipientId || actorNotifId == null)
                {
                    actorNotifId = notif.Id;
                }
            }

            await context.SaveChangesAsync(cancellationToken);
            return actorNotifId;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to persist notification for system event");
            return null;
        }
    }
}
