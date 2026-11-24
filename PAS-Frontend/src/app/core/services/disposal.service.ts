import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface DisposalRecord {
  id: string;
  itemId: string;
  itemName: string;
  sku: string;
  unitOfMeasure: string;
  quantity: number;
  disposalDate: string;
  disposedBy: string;
  disposedByName: string;
  reason: string;
  status: string;
  approvedById?: string;
  approvedByName?: string;
  approvedDate?: string;
  approvalRemarks?: string;
  estimatedValue: number;
  actualValue?: number;
}

export interface DisposalItemDetail {
  itemId: string;
  itemName: string;
  sku: string;
  quantity: number;
  availableStock: number;
  unitCost: number;
  totalValue: number;
  reason: string;
}

export interface DisposalAudit {
  date: string;
  action: string;
  performedBy: string;
  remarks?: string;
}

export interface DisposalApproval {
  approvedById?: string;
  approvedByName?: string;
  approvedDate?: string;
  remarks?: string;
  status?: string;
}

export interface DisposalRecordDetail extends DisposalRecord {
  items: DisposalItemDetail[];
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  auditHistory: DisposalAudit[];
  approval: DisposalApproval;
}

export interface DisposalPaginatedResponse {
  items: DisposalRecord[];
  pageNumber: number;
  totalPages: number;
  totalCount: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

export interface DisposalApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  statusCode: number;
  errors?: string[];
}

export interface DecideDisposalBody {
  id: string;
  isApproved: boolean;
  remarks?: string;
  actualValue?: number;
}

export interface GetDisposalParams {
  itemId?: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
  searchTerm?: string;
  pageNumber?: number;
  pageSize?: number;
}

@Injectable({
  providedIn: 'root'
})
export class DisposalService {
  private readonly baseUrl = '/api/disposalrecords';

  constructor(private readonly http: HttpClient) {}

  getAll(params?: GetDisposalParams): Observable<DisposalApiResponse<DisposalPaginatedResponse>> {
    let httpParams = new HttpParams();

    if (params) {
      if (params.pageNumber) {
        httpParams = httpParams.set('pageNumber', params.pageNumber.toString());
      }
      if (params.pageSize) {
        httpParams = httpParams.set('pageSize', params.pageSize.toString());
      }
      if (params.status && params.status !== 'All') {
        httpParams = httpParams.set('status', params.status);
      }
      if (params.searchTerm) {
        httpParams = httpParams.set('searchTerm', params.searchTerm.trim());
      }
      if (params.itemId) {
        httpParams = httpParams.set('itemId', params.itemId);
      }
      if (params.fromDate) {
        httpParams = httpParams.set('fromDate', params.fromDate);
      }
      if (params.toDate) {
        httpParams = httpParams.set('toDate', params.toDate);
      }
    }

    return this.http.get<DisposalApiResponse<DisposalPaginatedResponse>>(this.baseUrl, {
      params: httpParams
    });
  }

  getById(id: string): Observable<DisposalApiResponse<DisposalRecordDetail>> {
    return this.http.get<DisposalApiResponse<DisposalRecordDetail>>(`${this.baseUrl}/${id}`);
  }

  decide(id: string, body: DecideDisposalBody): Observable<DisposalApiResponse<any>> {
    return this.http.post<DisposalApiResponse<any>>(`${this.baseUrl}/${id}/approve`, body);
  }
}
