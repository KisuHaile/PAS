namespace Application.Constants
{
    public static class SystemRoles
    {
        // ========== SYSTEM ROLES ==========
        public const string SuperAdmin = "Super Admin";
        public const string Admin = "Admin";
        public const string Manager = "Manager";
        public const string StoreKeeper = "StoreKeeper";
        public const string Employee = "Employee";
        public const string StoreManager = "Store Manager";
        public const string StoreOfficer = "Store Officer";
        public const string PropertyManager = "Property Manager";
        public const string PropertyOfficer = "Property Officer";
        public const string RequisitionOfficer = "Requisition Officer";
        public const string Approver = "Approver";
        public const string Auditor = "Auditor";
        public const string Inspector = "Inspector";
        public const string Staff = "Staff";
        public const string Viewer = "Viewer";

        // ========== GET ALL ROLES ==========
        public static List<string> GetAll()
        {
            return new List<string>
            {
                SuperAdmin, Admin, Manager, StoreKeeper, Employee,
                StoreManager, StoreOfficer, PropertyManager, PropertyOfficer,
                RequisitionOfficer, Approver, Auditor, Inspector, Staff, Viewer
            };
        }

        // ========== CHECK IF ROLE EXISTS ==========
        public static bool IsValid(string role)
        {
            return GetAll().Contains(role);
        }

        // ========== GET ADMIN ROLES ==========
        public static List<string> GetAdminRoles()
        {
            return new List<string> { SuperAdmin, Admin };
        }

        // ========== GET MANAGER ROLES ==========
        public static List<string> GetManagerRoles()
        {
            return new List<string> { StoreManager, PropertyManager };
        }

        // ========== GET OFFICER ROLES ==========
        public static List<string> GetOfficerRoles()
        {
            return new List<string> { StoreOfficer, PropertyOfficer, RequisitionOfficer };
        }

        // ========== GET APPROVER ROLES ==========
        public static List<string> GetApproverRoles()
        {
            return new List<string> { Admin, StoreManager, PropertyManager, Approver };
        }

        // ========== DEFAULT ROLE PERMISSIONS ==========
        public static class DefaultPermissions
        {
            public static Dictionary<string, List<string>> Get()
            {
                return new Dictionary<string, List<string>>
                {
                    [SuperAdmin] = new List<string>
                    {
                        Permissions.Catalog.ViewCategories, Permissions.Catalog.CreateCategory,
                        Permissions.Catalog.EditCategory, Permissions.Catalog.DeleteCategory,
                        Permissions.Catalog.ViewItems, Permissions.Catalog.CreateItem,
                        Permissions.Catalog.EditItem, Permissions.Catalog.DeleteItem,
                        Permissions.Storage.ViewWarehouses, Permissions.Storage.CreateWarehouse,
                        Permissions.Storage.EditWarehouse, Permissions.Storage.DeleteWarehouse,
                        Permissions.Storage.ViewInventory, Permissions.Storage.AdjustStock,
                        Permissions.Property.ViewProperties, Permissions.Property.CreateProperty,
                        Permissions.Property.EditProperty, Permissions.Property.DeleteProperty,
                        Permissions.Property.TransferProperty, Permissions.Property.AssignProperty,
                        Permissions.Requisition.ViewRequisitions, Permissions.Requisition.CreateRequisition,
                        Permissions.Requisition.ApproveRequisition, Permissions.Requisition.IssueRequisition,
                        Permissions.UserManagement.ViewUsers, Permissions.UserManagement.CreateUser,
                        Permissions.UserManagement.EditUser, Permissions.UserManagement.DeleteUser,
                        Permissions.Reports.ViewReports, Permissions.Reports.ExportReports,
                        Permissions.System.ViewSystemSettings, Permissions.System.EditSystemSettings,
                        Permissions.Audit.ViewAuditTrail
                    },

                    [Admin] = new List<string>
                    {
                        Permissions.Catalog.ViewCategories, Permissions.Catalog.CreateCategory, Permissions.Catalog.EditCategory,
                        Permissions.Catalog.ViewItems, Permissions.Catalog.CreateItem, Permissions.Catalog.EditItem,
                        Permissions.Storage.ViewWarehouses, Permissions.Storage.CreateWarehouse, Permissions.Storage.EditWarehouse,
                        Permissions.Storage.ViewInventory, Permissions.Storage.AdjustStock,
                        Permissions.Property.ViewProperties, Permissions.Property.CreateProperty, Permissions.Property.EditProperty,
                        Permissions.Property.TransferProperty, Permissions.Property.AssignProperty,
                        Permissions.Requisition.ViewRequisitions, Permissions.Requisition.CreateRequisition,
                        Permissions.Requisition.ApproveRequisition, Permissions.Requisition.IssueRequisition,
                        Permissions.UserManagement.ViewUsers, Permissions.UserManagement.CreateUser,
                        Permissions.UserManagement.EditUser, Permissions.UserManagement.ViewRoles,
                        Permissions.Reports.ViewReports, Permissions.Reports.ExportReports
                    },

                    [StoreManager] = new List<string>
                    {
                        Permissions.Catalog.ViewCategories, Permissions.Catalog.ViewItems,
                        Permissions.Storage.ViewWarehouses, Permissions.Storage.CreateWarehouse, Permissions.Storage.EditWarehouse,
                        Permissions.Storage.ViewInventory, Permissions.Storage.AdjustStock, Permissions.Storage.TransferStock,
                        Permissions.Requisition.ViewRequisitions, Permissions.Requisition.ApproveRequisition,
                        Permissions.Requisition.IssueRequisition,
                        Permissions.Receiving.ViewReceivingNotes, Permissions.Receiving.CreateReceivingNote,
                        Permissions.Reports.ViewReports
                    },

                    [StoreOfficer] = new List<string>
                    {
                        Permissions.Catalog.ViewCategories, Permissions.Catalog.ViewItems,
                        Permissions.Storage.ViewWarehouses, Permissions.Storage.ViewShelfLocations,
                        Permissions.Storage.ViewInventory, Permissions.Storage.CountStock,
                        Permissions.Requisition.ViewRequisitions, Permissions.Requisition.IssueRequisition,
                        Permissions.Receiving.ViewReceivingNotes, Permissions.Receiving.CreateReceivingNote,
                        Permissions.Reports.ViewReports
                    },

                    [PropertyManager] = new List<string>
                    {
                        Permissions.Catalog.ViewCategories, Permissions.Catalog.ViewItems,
                        Permissions.Property.ViewProperties, Permissions.Property.CreateProperty,
                        Permissions.Property.EditProperty, Permissions.Property.TransferProperty,
                        Permissions.Property.AssignProperty, Permissions.Property.DisposeProperty,
                        Permissions.Property.ViewPropertyTypes, Permissions.Property.ManagePropertyTypes,
                        Permissions.Property.ViewLocations, Permissions.Property.ManageLocations,
                        Permissions.Requisition.ViewRequisitions, Permissions.Requisition.ApproveRequisition,
                        Permissions.Reports.ViewReports
                    },

                    [PropertyOfficer] = new List<string>
                    {
                        Permissions.Catalog.ViewCategories, Permissions.Catalog.ViewItems,
                        Permissions.Property.ViewProperties, Permissions.Property.CreateProperty,
                        Permissions.Property.EditProperty, Permissions.Property.ViewPropertyTypes,
                        Permissions.Property.ViewLocations,
                        Permissions.Reports.ViewReports
                    },

                    [RequisitionOfficer] = new List<string>
                    {
                        Permissions.Catalog.ViewItems,
                        Permissions.Requisition.ViewRequisitions, Permissions.Requisition.CreateRequisition,
                        Permissions.Requisition.EditRequisition, Permissions.Requisition.ViewSIV,
                        Permissions.Reports.ViewReports
                    },

                    [Approver] = new List<string>
                    {
                        Permissions.Requisition.ViewRequisitions, Permissions.Requisition.ApproveRequisition,
                        Permissions.Requisition.RejectRequisition,
                        Permissions.TransferReturn.ViewTransfers, Permissions.TransferReturn.ApproveTransfer,
                        Permissions.Reports.ViewReports
                    },

                    [Auditor] = new List<string>
                    {
                        Permissions.Reports.ViewReports, Permissions.Reports.ExportReports,
                        Permissions.Audit.ViewAuditTrail,
                        Permissions.Storage.ViewInventory,
                        Permissions.Property.ViewProperties
                    },

                    [Staff] = new List<string>
                    {
                        Permissions.Reports.ViewDashboard,
                        Permissions.Property.ViewProperties,
                        Permissions.Property.ViewAssignedProperties,
                        Permissions.Property.RequestPropertyReturn,
                        Permissions.Property.ReportDamagedProperty,
                        Permissions.Property.ReportLostProperty,
                        Permissions.Storage.ViewInventory,
                        Permissions.Requisition.ViewRequisitions,
                        Permissions.Requisition.CreateRequisition,
                        Permissions.Requisition.CancelRequisition,
                        Permissions.Catalog.ViewItems
                    },

                    [Viewer] = new List<string>
                    {
                        Permissions.Reports.ViewDashboard,
                        Permissions.Catalog.ViewItems
                    }
                };
            }
        }

        public static class RolePermissions
        {
            public static readonly string[] AdminPermissions =
            {
                // 1. Dashboard
                Permissions.Reports.ViewDashboard,
                Permissions.Reports.ExportDashboard,
                // 2. Property Management
                Permissions.Property.ViewProperties,
                Permissions.Property.CreateProperty,
                Permissions.Property.EditProperty,
                Permissions.Property.DeleteProperty,
                Permissions.Property.TransferProperty,
                Permissions.Property.AssignProperty,
                Permissions.Property.DisposeProperty,
                Permissions.Property.ViewPropertyTypes,
                Permissions.Property.ManagePropertyTypes,
                Permissions.Property.ViewLocations,
                Permissions.Property.ManageLocations,
                Permissions.Property.ViewSafetyBoxes,
                Permissions.Property.ManageSafetyBoxes,
                // 3. Inventory
                Permissions.Storage.ViewInventory,
                Permissions.Storage.AdjustStock,
                Permissions.Storage.TransferStock,
                Permissions.Storage.ExportInventory,
                Permissions.Storage.ViewWarehouses,
                Permissions.Storage.CreateWarehouse,
                Permissions.Storage.EditWarehouse,
                Permissions.Storage.DeleteWarehouse,
                Permissions.Storage.ViewShelfLocations,
                Permissions.Storage.CreateShelfLocation,
                Permissions.Storage.EditShelfLocation,
                Permissions.Storage.DeleteShelfLocation,
                Permissions.Storage.ViewStockLedger,
                Permissions.Catalog.ViewCategories,
                Permissions.Catalog.CreateCategory,
                Permissions.Catalog.EditCategory,
                Permissions.Catalog.DeleteCategory,
                Permissions.Catalog.ViewItems,
                Permissions.Catalog.CreateItem,
                Permissions.Catalog.EditItem,
                Permissions.Catalog.DeleteItem,
                Permissions.Receiving.ViewReceivingNotes,
                Permissions.Receiving.CreateReceivingNote,
                Permissions.Receiving.ViewSuppliers,
                Permissions.Receiving.CreateSupplier,
                Permissions.Receiving.EditSupplier,
                Permissions.Receiving.DeleteSupplier,
                Permissions.Receiving.PerformInspection,
                Permissions.Receiving.ViewInspections,
                // 4. User Management
                Permissions.UserManagement.ViewUsers,
                Permissions.UserManagement.CreateUser,
                Permissions.UserManagement.EditUser,
                Permissions.UserManagement.DeleteUser,
                Permissions.UserManagement.ActivateUser,
                Permissions.UserManagement.DeactivateUser,
                Permissions.UserManagement.ResetUserPassword,
                Permissions.UserManagement.ViewRoles,
                Permissions.UserManagement.CreateRole,
                Permissions.UserManagement.EditRole,
                Permissions.UserManagement.DeleteRole,
                Permissions.UserManagement.AssignRoles,
                Permissions.UserManagement.ViewPermissions,
                Permissions.UserManagement.ManagePermissions,
                Permissions.UserManagement.ViewEmployees,
                Permissions.UserManagement.ManageEmployees,
                // 5. Notification Settings
                Permissions.Notification.ReceiveWelcomeEmail,
                Permissions.Notification.ReceiveApprovalEmails,
                Permissions.Notification.ReceiveLowStockAlerts,
                Permissions.Notification.ReceiveSystemAnnouncements,
                Permissions.Notification.ViewNotifications,
                // 6. Requisition Management
                Permissions.Requisition.ViewRequisitions,
                Permissions.Requisition.CreateRequisition,
                Permissions.Requisition.EditRequisition,
                Permissions.Requisition.DeleteRequisition,
                Permissions.Requisition.ApproveRequisition,
                Permissions.Requisition.RejectRequisition,
                Permissions.Requisition.CancelRequisition,
                Permissions.Requisition.CompleteRequisition,
                Permissions.Requisition.ViewSIV,
                // 6b. Property Issuing & Returns (RequestPropertyReturn excluded for Admin)
                Permissions.Requisition.IssueRequisition,
                Permissions.Property.ViewAssignedProperties,
                Permissions.Property.ReturnProperty,
                Permissions.Property.ReportDamagedProperty,
                Permissions.Property.ReportLostProperty,
                // Workflow, Reports & System
                Permissions.Workflow.ViewWorkflows,
                Permissions.Workflow.CreateWorkflow,
                Permissions.Workflow.EditWorkflow,
                Permissions.Workflow.DeleteWorkflow,
                Permissions.Workflow.ManageApprovers,
                Permissions.Reports.ViewReports,
                Permissions.Reports.ExportReports,
                Permissions.System.ViewSystemSettings,
                Permissions.System.EditSystemSettings,
                Permissions.Audit.ViewAuditTrail
            };

            public static readonly string[] ManagerPermissions =
            {
                // 1. Dashboard
                Permissions.Reports.ViewDashboard,
                Permissions.Reports.ExportDashboard,
                // 2. Property Management (View only)
                Permissions.Property.ViewProperties,
                // 3. Inventory (View, Authorize Transfer, Export; no AdjustStock)
                Permissions.Storage.ViewInventory,
                Permissions.Storage.TransferStock,
                Permissions.Storage.ExportInventory,
                Permissions.Storage.ViewWarehouses,
                Permissions.Storage.ViewShelfLocations,
                Permissions.Storage.ViewStockLedger,
                Permissions.Catalog.ViewItems,
                Permissions.Receiving.PerformInspection,
                Permissions.Receiving.ViewInspections,
                Permissions.TransferReturn.ViewTransfers,
                Permissions.TransferReturn.ApproveTransfer,
                // 5. Notification Settings (All 4 enabled)
                Permissions.Notification.ReceiveWelcomeEmail,
                Permissions.Notification.ReceiveApprovalEmails,
                Permissions.Notification.ReceiveLowStockAlerts,
                Permissions.Notification.ReceiveSystemAnnouncements,
                Permissions.Notification.ViewNotifications,
                // 6. Requisition Management (View, Create, Approve, Reject; no Cancel)
                Permissions.Requisition.ViewRequisitions,
                Permissions.Requisition.CreateRequisition,
                Permissions.Requisition.ApproveRequisition,
                Permissions.Requisition.RejectRequisition,
                Permissions.Requisition.ViewSIV,
                // 6b. Property Issuing & Returns (ViewAssigned, ReportDamaged, ReportLost)
                Permissions.Property.ViewAssignedProperties,
                Permissions.Property.ReportDamagedProperty,
                Permissions.Property.ReportLostProperty,
                // Preserved Workflow & Reports
                Permissions.Workflow.ViewWorkflows,
                Permissions.Workflow.CreateWorkflow,
                Permissions.Workflow.EditWorkflow,
                Permissions.Workflow.DeleteWorkflow,
                Permissions.Workflow.ManageApprovers,
                Permissions.Reports.ViewReports,
                Permissions.Reports.ExportReports,
                Permissions.Audit.ViewAuditTrail
            };

            public static readonly string[] StoreKeeperPermissions =
            {
                // 1. Dashboard
                Permissions.Reports.ViewDashboard,
                Permissions.Reports.ExportDashboard,
                // 2. Property Management (View, Create, Edit; no Delete)
                Permissions.Property.ViewProperties,
                Permissions.Property.CreateProperty,
                Permissions.Property.EditProperty,
                Permissions.Property.TransferProperty,
                Permissions.Property.AssignProperty,
                Permissions.Property.ViewPropertyTypes,
                Permissions.Property.ViewLocations,
                Permissions.Property.ViewSafetyBoxes,
                // 3. Inventory (View, Adjust, Execute Transfer, Export)
                Permissions.Storage.ViewInventory,
                Permissions.Storage.AdjustStock,
                Permissions.Storage.TransferStock,
                Permissions.Storage.ExportInventory,
                Permissions.Storage.CountStock,
                Permissions.Storage.ViewStockLedger,
                Permissions.Storage.ViewWarehouses,
                Permissions.Storage.ViewShelfLocations,
                Permissions.Catalog.ViewCategories,
                Permissions.Catalog.CreateCategory,
                Permissions.Catalog.EditCategory,
                Permissions.Catalog.DeleteCategory,
                Permissions.Catalog.ViewItems,
                Permissions.Catalog.CreateItem,
                Permissions.Catalog.EditItem,
                Permissions.Receiving.ViewReceivingNotes,
                Permissions.Receiving.CreateReceivingNote,
                Permissions.Receiving.ProcessReceivingNote,
                Permissions.Receiving.PerformInspection,
                Permissions.Receiving.ViewInspections,
                // 5. Notification Settings (Welcome, Low Stock, Announcements; no ApprovalEmails)
                Permissions.Notification.ReceiveWelcomeEmail,
                Permissions.Notification.ReceiveLowStockAlerts,
                Permissions.Notification.ReceiveSystemAnnouncements,
                Permissions.Notification.ViewNotifications,
                // 6. Requisition Management (View only)
                Permissions.Requisition.ViewRequisitions,
                Permissions.Requisition.ViewSIV,
                Permissions.Requisition.CreateSIV,
                Permissions.Requisition.PrintSIV,
                // 6b. Property Issuing & Returns (Issue, ViewAssigned, Return, ReportDamaged, ReportLost)
                Permissions.Requisition.IssueRequisition,
                Permissions.Property.ViewAssignedProperties,
                Permissions.Property.ReturnProperty,
                Permissions.Property.ReportDamagedProperty,
                Permissions.Property.ReportLostProperty,
                // Reports & Transfers
                Permissions.TransferReturn.ViewTransfers,
                Permissions.TransferReturn.CreateTransfer,
                Permissions.TransferReturn.ViewReturns,
                Permissions.Reports.ViewReports
            };

            public static readonly string[] EmployeePermissions =
            {
                // 1. Dashboard (View only; no Export)
                Permissions.Reports.ViewDashboard,
                // 2. Property Management (View only - own assigned visibility)
                Permissions.Property.ViewProperties,
                // 3. Inventory (View only; no Adjust/Transfer/Export)
                Permissions.Storage.ViewInventory,
                Permissions.Catalog.ViewItems,
                // 5. Notification Settings (Welcome, Approvals, Announcements; no LowStockAlerts)
                Permissions.Notification.ReceiveWelcomeEmail,
                Permissions.Notification.ReceiveApprovalEmails,
                Permissions.Notification.ReceiveSystemAnnouncements,
                Permissions.Notification.ViewNotifications,
                // 6. Requisition Management (View own, Create, Cancel own pending)
                Permissions.Requisition.ViewRequisitions,
                Permissions.Requisition.CreateRequisition,
                Permissions.Requisition.CancelRequisition,
                // 6b. Property Issuing & Returns (ViewAssigned, RequestReturn, ReportDamaged, ReportLost)
                Permissions.Property.ViewAssignedProperties,
                Permissions.Property.RequestPropertyReturn,
                Permissions.Property.ReportDamagedProperty,
                Permissions.Property.ReportLostProperty,
                Permissions.TransferReturn.ViewReturns,
                Permissions.TransferReturn.CreateReturn
            };

            public static readonly string[] StoreOfficerPermissions = StoreKeeperPermissions;
            public static readonly string[] StaffPermissions = EmployeePermissions;
            public static readonly string[] InspectorPermissions = { Permissions.Receiving.PerformInspection, Permissions.Receiving.ViewInspections };
            public static readonly string[] ApproverPermissions = { Permissions.Requisition.ApproveRequisition, Permissions.TransferReturn.ApproveTransfer };

            public static string[] GetForRole(string? roleName)
            {
                if (string.IsNullOrWhiteSpace(roleName))
                {
                    return Array.Empty<string>();
                }

                return roleName.Trim().ToLowerInvariant() switch
                {
                    "super admin" or "admin" => AdminPermissions.Distinct().ToArray(),
                    "manager" or "store manager" or "property manager" => ManagerPermissions.Distinct().ToArray(),
                    "storekeeper" or "store keeper" or "store officer" => StoreKeeperPermissions.Distinct().ToArray(),
                    "employee" or "staff" => EmployeePermissions.Distinct().ToArray(),
                    "inspector" => InspectorPermissions,
                    "approver" => ApproverPermissions,
                    _ => Array.Empty<string>()
                };
            }
        }
    }
}