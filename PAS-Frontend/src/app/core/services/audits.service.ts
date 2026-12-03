import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { ApiResponseModel } from '../models/api-response.model';
import { API_ENDPOINTS } from '../../config/api.config';
import { DocumentAttachmentDto } from './documents.service';

export type ComplianceAuditStatus = 'Planned' | 'In Progress' | 'Completed';

export interface ComplianceAuditDto {
  id: string;
  reference: string;
  title: string;
  scope: string;
  status: ComplianceAuditStatus;
  leadAuditorName: string;
  plannedStartDate: string;
  dueDate: string;
  completedDate?: string | null;
  findings?: string | null;
  createdById: string;
  createdByName: string;
  createdAt: string;
  updatedAt?: string | null;
  isOverdue: boolean;
}

export interface ComplianceAuditHistoryDto {
  date: string;
  action: string;
  performedBy: string;
}

export interface ComplianceAuditDetailDto extends ComplianceAuditDto {
  linkedDocuments: DocumentAttachmentDto[];
  auditHistory: ComplianceAuditHistoryDto[];
}

export interface ComplianceAuditSummaryDto {
  totalCount: number;
  plannedCount: number;
  inProgressCount: number;
  pendingCount: number;
  completedCount: number;
  overdueCount: number;
}

export interface PaginatedAuditsResponse {
  items: ComplianceAuditDto[];
  pageNumber: number;
  totalPages: number;
  totalCount: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

export interface GetAuditsParams {
  status?: string;
  searchTerm?: string;
  pageNumber?: number;
  pageSize?: number;
}

export interface CreateAuditPayload {
  title: string;
  scope: string;
  leadAuditorName?: string;
  plannedStartDate: string;
  dueDate: string;
  findings?: string;
}

export interface UpdateAuditPayload {
  title: string;
  scope: string;
  leadAuditorName: string;
  plannedStartDate: string;
  dueDate: string;
  findings?: string;
}

export interface UpdateAuditStatusPayload {
  status: 'In Progress' | 'Completed';
  findings?: string;
}

@Injectable({ providedIn: 'root' })
export class AuditsService {
  constructor(private readonly apiService: ApiService) {}

  getAll(params?: GetAuditsParams): Observable<ApiResponseModel<PaginatedAuditsResponse>> {
    const query: Record<string, unknown> = {};
    if (params) {
      if (params.status && params.status !== 'All') query['status'] = params.status;
      if (params.searchTerm?.trim()) query['searchTerm'] = params.searchTerm.trim();
      if (params.pageNumber) query['pageNumber'] = params.pageNumber;
      if (params.pageSize) query['pageSize'] = params.pageSize;
    }
    return this.apiService.get<PaginatedAuditsResponse>(API_ENDPOINTS.AUDITS.GET_ALL, query);
  }

  getSummary(): Observable<ApiResponseModel<ComplianceAuditSummaryDto>> {
    return this.apiService.get<ComplianceAuditSummaryDto>(API_ENDPOINTS.AUDITS.SUMMARY);
  }

  getById(id: string): Observable<ApiResponseModel<ComplianceAuditDetailDto>> {
    return this.apiService.get<ComplianceAuditDetailDto>(API_ENDPOINTS.AUDITS.GET_BY_ID(id));
  }

  create(payload: CreateAuditPayload): Observable<ApiResponseModel<string>> {
    return this.apiService.post<string>(API_ENDPOINTS.AUDITS.CREATE, payload);
  }

  update(id: string, payload: UpdateAuditPayload): Observable<ApiResponseModel<unknown>> {
    return this.apiService.put<unknown>(API_ENDPOINTS.AUDITS.UPDATE(id), payload);
  }

  updateStatus(id: string, payload: UpdateAuditStatusPayload): Observable<ApiResponseModel<unknown>> {
    return this.apiService.patch<unknown>(API_ENDPOINTS.AUDITS.UPDATE_STATUS(id), payload);
  }
}
