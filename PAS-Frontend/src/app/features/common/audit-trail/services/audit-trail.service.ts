import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '../../../../core/services/api.service';
import { API_ENDPOINTS } from '../../../../config/api.config';
import { ApiResponse } from '../../../../types/api-response.type';
import {
  AuditSummary,
  AuditTrail,
  AuditTrailFilters,
  AuditTrailQueryParams,
  PaginatedAuditTrailResponse,
} from '../models/audit-trail.model';

@Injectable({
  providedIn: 'root',
})
export class AuditTrailService {
  constructor(private readonly apiService: ApiService) {}

  getAuditTrails(params?: AuditTrailQueryParams): Observable<ApiResponse<PaginatedAuditTrailResponse>> {
    const query: Record<string, unknown> = {};
    if (params) {
      if (params.userName?.trim()) query['userName'] = params.userName.trim();
      if (params.action && params.action !== 'All') query['action'] = params.action;
      if (params.entityName && params.entityName !== 'All') query['entityName'] = params.entityName;
      if (params.fromDate) query['fromDate'] = params.fromDate;
      if (params.toDate) query['toDate'] = params.toDate;
      if (params.pageNumber) query['pageNumber'] = params.pageNumber;
      if (params.pageSize) query['pageSize'] = params.pageSize;
    }
    return this.apiService.get<PaginatedAuditTrailResponse>(API_ENDPOINTS.AUDIT_TRAILS.GET_ALL, query);
  }

  getSummary(): Observable<ApiResponse<AuditSummary>> {
    return this.apiService.get<AuditSummary>(API_ENDPOINTS.AUDIT_TRAILS.SUMMARY);
  }

  getFilters(): Observable<ApiResponse<AuditTrailFilters>> {
    return this.apiService.get<AuditTrailFilters>(API_ENDPOINTS.AUDIT_TRAILS.FILTERS);
  }

  getByEntity(entityName: string, entityId: string): Observable<ApiResponse<AuditTrail[]>> {
    return this.apiService.get<AuditTrail[]>(API_ENDPOINTS.AUDIT_TRAILS.BY_ENTITY, {
      entityName,
      entityId,
    });
  }
}
