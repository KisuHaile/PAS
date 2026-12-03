import { Injectable } from '@angular/core';
import { HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { ApiResponseModel } from '../models/api-response.model';

export interface InspectionDto {
  id: string;
  receivingNoteId: string;
  grnNumber?: string;
  supplierName?: string;
  inspectorId: string;
  inspectorName?: string;
  isPassed: boolean;
  status?: string;
  deviationNotes?: string;
  inspectionDate: string;
  receivedQuantity: number;
  items: InspectionItemDto[];
  receivingNoteSummary?: {
    id: string;
    grnNumber: string;
    supplierName: string;
    receivedDate: string;
    receivedBy: string;
    totalItems: number;
    totalQuantity: number;
  };
}

export interface InspectionItemDto {
  itemId: string;
  itemName?: string;
  sku?: string;
  receivedQuantity: number;
  inspectedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  remarks?: string;
  isPassed: boolean;
}

export interface PaginatedInspectionResponse {
  items: InspectionDto[];
  pageNumber: number;
  totalPages: number;
  totalCount: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

export interface InspectionSummaryDto {
  totalCount: number;
  passedCount: number;
  failedCount: number;
}

export interface CreateInspectionCommand {
  receivingNoteId: string;
  items: InspectionItemCommand[];
  deviationNotes?: string;
  deviations?: InspectionDeviationCommand[];
}

export interface InspectionItemCommand {
  itemId: string;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  remarks?: string;
}

export interface InspectionDeviationCommand {
  type?: string;
  description?: string;
  severity?: string;
  correctiveAction?: string;
}

@Injectable({ providedIn: 'root' })
export class InspectionsService {
  constructor(private apiService: ApiService) {}

  getAll(params?: {
    receivingNoteId?: string;
    isPassed?: boolean;
    fromDate?: string;
    toDate?: string;
    searchTerm?: string;
    pageNumber?: number;
    pageSize?: number;
  }): Observable<ApiResponseModel<PaginatedInspectionResponse>> {
    return this.apiService.get<PaginatedInspectionResponse>('Inspections', this.buildParams(params));
  }

  getSummary(params?: {
    receivingNoteId?: string;
    isPassed?: boolean;
    fromDate?: string;
    toDate?: string;
    searchTerm?: string;
  }): Observable<ApiResponseModel<InspectionSummaryDto>> {
    return this.apiService.get<InspectionSummaryDto>('Inspections/summary', this.buildParams(params));
  }

  private buildParams(params?: Record<string, unknown>): HttpParams {
    let httpParams = new HttpParams();
    if (!params) {
      return httpParams;
    }

    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) {
        continue;
      }
      if (typeof value === 'boolean') {
        httpParams = httpParams.set(key, value.toString());
      } else if (typeof value === 'number') {
        if (!Number.isNaN(value)) {
          httpParams = httpParams.set(key, value.toString());
        }
      } else if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length > 0) {
          httpParams = httpParams.set(key, trimmed);
        }
      }
    }

    return httpParams;
  }

  getById(id: string): Observable<ApiResponseModel<InspectionDto>> {
    return this.apiService.get<InspectionDto>(`Inspections/${id}`);
  }

  create(data: CreateInspectionCommand): Observable<ApiResponseModel<string>> {
    return this.apiService.post<string>('Inspections', data);
  }
}
