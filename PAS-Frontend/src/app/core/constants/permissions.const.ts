export const PERMISSIONS = {
  VIEW_DASHBOARD: 'Reports.Dashboard.View',
  EXPORT_DASHBOARD: 'Reports.Dashboard.Export',

  VIEW_PROPERTIES: 'Property.Properties.View',
  CREATE_PROPERTIES: 'Property.Properties.Create',
  EDIT_PROPERTIES: 'Property.Properties.Edit',
  DELETE_PROPERTIES: 'Property.Properties.Delete',

  VIEW_STOCK: 'Storage.Inventory.View',
  ADJUST_STOCK: 'Storage.Inventory.Adjust',
  TRANSFER_STOCK: 'Storage.Inventory.Transfer',
  EXPORT_INVENTORY: 'Storage.Inventory.Export',

  MANAGE_USERS: 'Users.View',
  VIEW_USERS: 'Users.View',
  CREATE_USERS: 'Users.Create',
  EDIT_USERS: 'Users.Edit',
  DELETE_USERS: 'Users.Delete',

  VIEW_REQUISITIONS: 'Requisition.View',
  CREATE_REQUISITIONS: 'Requisition.Create',
  APPROVE_REQUISITIONS: 'Requisition.Approve',
  REJECT_REQUISITIONS: 'Requisition.Reject',
  CANCEL_REQUISITIONS: 'Requisition.Cancel',

  ISSUE_PROPERTIES: 'Requisition.Issue',
  VIEW_ASSIGNED_PROPERTIES: 'Property.Properties.ViewAssigned',
  RETURN_PROPERTIES: 'Property.Properties.Return',
  REQUEST_PROPERTY_RETURN: 'Property.Properties.RequestReturn',
  REPORT_DAMAGED_PROPERTIES: 'Property.Properties.ReportDamaged',
  REPORT_LOST_PROPERTIES: 'Property.Properties.ReportLost',

  NOTIFY_WELCOME_EMAIL: 'Notification.WelcomeEmail',
  NOTIFY_APPROVAL_EMAILS: 'Notification.ApprovalEmails',
  NOTIFY_LOW_STOCK_ALERTS: 'Notification.LowStockAlerts',
  NOTIFY_SYSTEM_ANNOUNCEMENTS: 'Notification.SystemAnnouncements',
} as const;

export interface RoleNotificationPreset {
  sendWelcomeEmail: boolean;
  sendApprovalEmails: boolean;
  sendLowStockAlerts: boolean;
  sendSystemAnnouncements: boolean;
}

export interface PermissionOption {
  name: string;
  code: string;
  checked: boolean;
  note?: string;
}

export interface PermissionCategoryGroup {
  category: string;
  icon: string;
  note?: string;
  items: PermissionOption[];
}

export function buildCorePermissionMatrix(): PermissionCategoryGroup[] {
  return [
    {
      category: 'Dashboard',
      icon: 'bi bi-grid',
      items: [
        { name: 'View Dashboard', code: PERMISSIONS.VIEW_DASHBOARD, checked: false },
        { name: 'Export Dashboard', code: PERMISSIONS.EXPORT_DASHBOARD, checked: false },
      ],
    },
    {
      category: 'Property Management',
      icon: 'bi bi-building',
      items: [
        { name: 'View Properties', code: PERMISSIONS.VIEW_PROPERTIES, checked: false },
        { name: 'Create Properties', code: PERMISSIONS.CREATE_PROPERTIES, checked: false },
        { name: 'Edit Properties', code: PERMISSIONS.EDIT_PROPERTIES, checked: false },
        { name: 'Delete Properties', code: PERMISSIONS.DELETE_PROPERTIES, checked: false },
      ],
    },
    {
      category: 'Inventory',
      icon: 'bi bi-boxes',
      note: 'Manager authorizes stock transfers; Storekeeper executes them.',
      items: [
        { name: 'View Stock', code: PERMISSIONS.VIEW_STOCK, checked: false },
        { name: 'Adjust Stock', code: PERMISSIONS.ADJUST_STOCK, checked: false },
        { name: 'Transfer Stock', code: PERMISSIONS.TRANSFER_STOCK, checked: false },
        { name: 'Export Inventory', code: PERMISSIONS.EXPORT_INVENTORY, checked: false },
      ],
    },
    {
      category: 'User Management',
      icon: 'bi bi-people',
      items: [
        { name: 'View Users', code: PERMISSIONS.VIEW_USERS, checked: false },
        { name: 'Create Users', code: PERMISSIONS.CREATE_USERS, checked: false },
        { name: 'Edit Users', code: PERMISSIONS.EDIT_USERS, checked: false },
        { name: 'Delete Users', code: PERMISSIONS.DELETE_USERS, checked: false },
      ],
    },
    {
      category: 'Requisition Management',
      icon: 'bi bi-file-text',
      note: 'Employees can view only their own requisitions and cancel their own pending requests.',
      items: [
        { name: 'View Requisitions', code: PERMISSIONS.VIEW_REQUISITIONS, checked: false },
        { name: 'Create Requisitions', code: PERMISSIONS.CREATE_REQUISITIONS, checked: false },
        { name: 'Approve Requisitions', code: PERMISSIONS.APPROVE_REQUISITIONS, checked: false },
        { name: 'Reject Requisitions', code: PERMISSIONS.REJECT_REQUISITIONS, checked: false },
        { name: 'Cancel Requisitions', code: PERMISSIONS.CANCEL_REQUISITIONS, checked: false },
      ],
    },
    {
      category: 'Property Issuing & Returns',
      icon: 'bi bi-arrow-left-right',
      items: [
        { name: 'Issue Properties', code: PERMISSIONS.ISSUE_PROPERTIES, checked: false },
        { name: 'View Assigned Properties', code: PERMISSIONS.VIEW_ASSIGNED_PROPERTIES, checked: false },
        { name: 'Return Properties', code: PERMISSIONS.RETURN_PROPERTIES, checked: false },
        { name: 'Request Property Return', code: PERMISSIONS.REQUEST_PROPERTY_RETURN, checked: false },
        { name: 'Report Damaged Properties', code: PERMISSIONS.REPORT_DAMAGED_PROPERTIES, checked: false },
        { name: 'Report Lost Properties', code: PERMISSIONS.REPORT_LOST_PROPERTIES, checked: false },
      ],
    },
  ];
}

export function normalizeRoleKey(roleName?: string | null): 'admin' | 'manager' | 'storekeeper' | 'employee' | '' {
  const r = String(roleName ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (r === 'admin' || r === 'superadmin') return 'admin';
  if (r === 'manager' || r === 'storemanager' || r === 'propertymanager') return 'manager';
  if (r === 'storekeeper' || r === 'storeofficer') return 'storekeeper';
  if (r === 'employee' || r === 'staff') return 'employee';
  return '';
}

export function getRolePermissionPreset(roleName?: string | null): string[] {
  switch (normalizeRoleKey(roleName)) {
    case 'admin':
      return [
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.EXPORT_DASHBOARD,
        PERMISSIONS.VIEW_PROPERTIES,
        PERMISSIONS.CREATE_PROPERTIES,
        PERMISSIONS.EDIT_PROPERTIES,
        PERMISSIONS.DELETE_PROPERTIES,
        PERMISSIONS.VIEW_STOCK,
        PERMISSIONS.ADJUST_STOCK,
        PERMISSIONS.TRANSFER_STOCK,
        PERMISSIONS.EXPORT_INVENTORY,
        PERMISSIONS.VIEW_USERS,
        PERMISSIONS.CREATE_USERS,
        PERMISSIONS.EDIT_USERS,
        PERMISSIONS.DELETE_USERS,
        PERMISSIONS.VIEW_REQUISITIONS,
        PERMISSIONS.CREATE_REQUISITIONS,
        PERMISSIONS.APPROVE_REQUISITIONS,
        PERMISSIONS.REJECT_REQUISITIONS,
        PERMISSIONS.CANCEL_REQUISITIONS,
        PERMISSIONS.ISSUE_PROPERTIES,
        PERMISSIONS.VIEW_ASSIGNED_PROPERTIES,
        PERMISSIONS.RETURN_PROPERTIES,
        PERMISSIONS.REPORT_DAMAGED_PROPERTIES,
        PERMISSIONS.REPORT_LOST_PROPERTIES,
        PERMISSIONS.NOTIFY_WELCOME_EMAIL,
        PERMISSIONS.NOTIFY_APPROVAL_EMAILS,
        PERMISSIONS.NOTIFY_LOW_STOCK_ALERTS,
        PERMISSIONS.NOTIFY_SYSTEM_ANNOUNCEMENTS,
      ];
    case 'manager':
      return [
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.EXPORT_DASHBOARD,
        PERMISSIONS.VIEW_PROPERTIES,
        PERMISSIONS.VIEW_STOCK,
        PERMISSIONS.TRANSFER_STOCK,
        PERMISSIONS.EXPORT_INVENTORY,
        PERMISSIONS.VIEW_REQUISITIONS,
        PERMISSIONS.CREATE_REQUISITIONS,
        PERMISSIONS.APPROVE_REQUISITIONS,
        PERMISSIONS.REJECT_REQUISITIONS,
        PERMISSIONS.VIEW_ASSIGNED_PROPERTIES,
        PERMISSIONS.REPORT_DAMAGED_PROPERTIES,
        PERMISSIONS.REPORT_LOST_PROPERTIES,
        PERMISSIONS.NOTIFY_WELCOME_EMAIL,
        PERMISSIONS.NOTIFY_APPROVAL_EMAILS,
        PERMISSIONS.NOTIFY_LOW_STOCK_ALERTS,
        PERMISSIONS.NOTIFY_SYSTEM_ANNOUNCEMENTS,
      ];
    case 'storekeeper':
      return [
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.EXPORT_DASHBOARD,
        PERMISSIONS.VIEW_PROPERTIES,
        PERMISSIONS.CREATE_PROPERTIES,
        PERMISSIONS.EDIT_PROPERTIES,
        PERMISSIONS.VIEW_STOCK,
        PERMISSIONS.ADJUST_STOCK,
        PERMISSIONS.TRANSFER_STOCK,
        PERMISSIONS.EXPORT_INVENTORY,
        PERMISSIONS.VIEW_REQUISITIONS,
        PERMISSIONS.ISSUE_PROPERTIES,
        PERMISSIONS.VIEW_ASSIGNED_PROPERTIES,
        PERMISSIONS.RETURN_PROPERTIES,
        PERMISSIONS.REPORT_DAMAGED_PROPERTIES,
        PERMISSIONS.REPORT_LOST_PROPERTIES,
        PERMISSIONS.NOTIFY_WELCOME_EMAIL,
        PERMISSIONS.NOTIFY_LOW_STOCK_ALERTS,
        PERMISSIONS.NOTIFY_SYSTEM_ANNOUNCEMENTS,
      ];
    case 'employee':
      return [
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.VIEW_PROPERTIES,
        PERMISSIONS.VIEW_STOCK,
        PERMISSIONS.VIEW_REQUISITIONS,
        PERMISSIONS.CREATE_REQUISITIONS,
        PERMISSIONS.CANCEL_REQUISITIONS,
        PERMISSIONS.VIEW_ASSIGNED_PROPERTIES,
        PERMISSIONS.REQUEST_PROPERTY_RETURN,
        PERMISSIONS.REPORT_DAMAGED_PROPERTIES,
        PERMISSIONS.REPORT_LOST_PROPERTIES,
        PERMISSIONS.NOTIFY_WELCOME_EMAIL,
        PERMISSIONS.NOTIFY_APPROVAL_EMAILS,
        PERMISSIONS.NOTIFY_SYSTEM_ANNOUNCEMENTS,
      ];
    default:
      return [];
  }
}

export function getRoleNotificationPreset(roleName?: string | null): RoleNotificationPreset {
  switch (normalizeRoleKey(roleName)) {
    case 'admin':
    case 'manager':
      return {
        sendWelcomeEmail: true,
        sendApprovalEmails: true,
        sendLowStockAlerts: true,
        sendSystemAnnouncements: true,
      };
    case 'storekeeper':
      return {
        sendWelcomeEmail: true,
        sendApprovalEmails: false,
        sendLowStockAlerts: true,
        sendSystemAnnouncements: true,
      };
    case 'employee':
      return {
        sendWelcomeEmail: true,
        sendApprovalEmails: true,
        sendLowStockAlerts: false,
        sendSystemAnnouncements: true,
      };
    default:
      return {
        sendWelcomeEmail: true,
        sendApprovalEmails: false,
        sendLowStockAlerts: false,
        sendSystemAnnouncements: true,
      };
  }
}



