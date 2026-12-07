export type AppRolePrefix = '/admin' | '/storekeeper' | '/manager' | '/employee' | '/compliance-officer';

export function detectRolePrefix(currentUrl: string): AppRolePrefix {
  if (currentUrl.startsWith('/storekeeper')) return '/storekeeper';
  if (currentUrl.startsWith('/manager')) return '/manager';
  if (currentUrl.startsWith('/compliance-officer')) return '/compliance-officer';
  if (currentUrl.startsWith('/employee')) return '/employee';
  return '/admin';
}

export function resolveNotificationRoute(
  message: string,
  rolePrefix: AppRolePrefix,
  explicitActionUrl?: string,
): string {
  if (explicitActionUrl && explicitActionUrl.trim().startsWith('/')) {
    return explicitActionUrl.trim();
  }

  const msg = (message || '').toLowerCase();

  if (rolePrefix === '/admin') {
    if (msg.includes('inspection passed') || msg.includes('inspection failed') || msg.includes('inspection log')) {
      return '/admin/receiving/logs';
    }
    if (msg.includes('grn') || msg.includes('inspect') || msg.includes('receiving note')) {
      return '/admin/receiving/inspection';
    }
    if (msg.includes('supplier') && (msg.includes('ai') || msg.includes('pr-') || msg.includes('requisition') || msg.includes('approved') || msg.includes('rejected'))) {
      return '/admin/requisitions';
    }
    if (msg.includes('pr-') || msg.includes('procurement requisition')) {
      return '/admin/requisitions';
    }
    if (msg.includes('service request') || msg.includes('sr-') || msg.includes('storekeeper') || msg.includes('request') || msg.includes('approval')) {
      return '/admin/requisitions/pending';
    }
    if (msg.includes('siv') || msg.includes('issue voucher')) {
      return '/admin/sivs';
    }
    if (msg.includes('low stock') || msg.includes('minimum threshold') || msg.includes('stock level') || msg.includes('out of stock')) {
      return '/admin/inventory/low-stock';
    }
    if (msg.includes('stock adjustment') || msg.includes('stock movement') || msg.includes('inventory')) {
      return '/admin/inventory/movements';
    }
    if (msg.includes('transfer')) {
      return '/admin/properties/transfers';
    }
    if (msg.includes('property') || msg.includes('asset')) {
      return '/admin/properties';
    }
    if (msg.includes('category') || msg.includes('subcategory')) {
      return '/admin/properties/categories';
    }
    if (msg.includes('user') || msg.includes('password') || msg.includes('role')) {
      return '/admin/users';
    }
    return '/admin/notifications';
  }

  if (rolePrefix === '/storekeeper') {
    if (msg.includes('grn') || msg.includes('receiving') || msg.includes('inspect')) {
      return '/storekeeper/receiving/grn';
    }
    if (msg.includes('siv') || msg.includes('issue')) {
      return '/storekeeper/issuing';
    }
    if (msg.includes('low stock')) {
      return '/storekeeper/inventory/low-stock';
    }
    if (msg.includes('stock adjustment')) {
      return '/storekeeper/inventory/adjustment';
    }
    if (msg.includes('transfer')) {
      return '/storekeeper/inventory/transfer';
    }
    if (msg.includes('property')) {
      return '/storekeeper/properties';
    }
    if (msg.includes('item') || msg.includes('catalog')) {
      return '/storekeeper/catalog';
    }
    if (msg.includes('request') || msg.includes('requisition') || msg.includes('approved') || msg.includes('rejected')) {
      return '/storekeeper/requests';
    }
    return '/storekeeper/notifications';
  }

  if (rolePrefix === '/manager') {
    if (msg.includes('grn') || msg.includes('inspect')) {
      return '/manager/approvals';
    }
    if (msg.includes('siv') || msg.includes('issue')) {
      return '/manager/sivs/all';
    }
    if (msg.includes('low stock')) {
      return '/manager/inventory/low-stock';
    }
    if (msg.includes('rejected')) {
      return '/manager/requests/rejected';
    }
    if (msg.includes('approved')) {
      return '/manager/requests/approved';
    }
    if (msg.includes('request') || msg.includes('requisition') || msg.includes('approval')) {
      return '/manager/requests/pending';
    }
    return '/manager/notifications';
  }

  if (rolePrefix === '/employee') {
    if (msg.includes('siv') || msg.includes('issued')) {
      return '/employee/requests/sivs';
    }
    if (msg.includes('completed')) {
      return '/employee/requests/completed';
    }
    if (msg.includes('approved')) {
      return '/employee/requests/approved';
    }
    if (msg.includes('rejected')) {
      return '/employee/requests/rejected';
    }
    if (msg.includes('request') || msg.includes('requisition')) {
      return '/employee/requests/pending';
    }
    return '/employee/dashboard/notifications';
  }

  if (rolePrefix === '/compliance-officer') {
    if (msg.includes('disposal')) return '/compliance-officer/disposal';
    if (msg.includes('inspect')) return '/compliance-officer/inspections';
    if (msg.includes('audit')) return '/compliance-officer/audits/pending';
    return '/compliance-officer/risk-alerts';
  }

  return `${rolePrefix}/notifications`;
}
