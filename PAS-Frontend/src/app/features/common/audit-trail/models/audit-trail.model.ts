export interface AuditTrail {
  id: string;
  userId: string;
  userName: string;
  action: string;
  entityName: string;
  entityId: string;
  actionDate: string;
  details: string;
}

export interface MostActiveUser {
  userId?: string | null;
  userName: string;
  actionCount: number;
}

export interface AuditSummary {
  totalEvents: number;
  todayEvents: number;
  thisWeekEvents: number;
  mostActiveUser: MostActiveUser | null;
  suspiciousCount: number | null;
  suspiciousActivityNote?: string;
}

export interface AuditTrailFilters {
  actions: string[];
  entityNames: string[];
}

export interface AuditTrailQueryParams {
  userName?: string;
  action?: string;
  entityName?: string;
  fromDate?: string;
  toDate?: string;
  pageNumber?: number;
  pageSize?: number;
}

export interface PaginatedAuditTrailResponse {
  items: AuditTrail[];
  pageNumber: number;
  totalPages: number;
  totalCount: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}
