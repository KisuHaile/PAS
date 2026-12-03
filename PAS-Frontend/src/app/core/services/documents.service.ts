import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { ApiResponseModel } from '../models/api-response.model';
import { API_ENDPOINTS } from '../../config/api.config';

export type DocumentClassification = 'Public' | 'Internal' | 'Confidential';
export type DocumentStatus = 'Pending Review' | 'Verified' | 'Archived';

export interface DocumentAttachmentDto {
  id: string;
  title: string;
  fileName: string;
  filePath: string;
  contentType: string;
  fileSize: number;
  category: string;
  description?: string | null;
  classification: DocumentClassification;
  status: DocumentStatus;
  expiryDate?: string | null;
  isExpired: boolean;
  isExpiringSoon: boolean;
  sha256Hash?: string | null;
  uploadedById: string;
  uploadedBy: string;
  verifiedById?: string | null;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  statusRemarks?: string | null;
  relatedEntityId: string;
  relatedEntityName: string;
  relatedEntityReference?: string | null;
  uploadedAt: string;
  downloadUrl: string;
  previewUrl: string;
}

export interface DocumentSummaryDto {
  totalDocuments: number;
  pendingReviewCount: number;
  verifiedCount: number;
  archivedCount: number;
  expiringSoonCount: number;
  expiredCount: number;
}

export interface PaginatedDocumentsResponse {
  items: DocumentAttachmentDto[];
  pageNumber: number;
  totalPages: number;
  totalCount: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

export interface GetDocumentsParams {
  searchTerm?: string;
  category?: string;
  entityName?: string;
  status?: string;
  classification?: string;
  pageNumber?: number;
  pageSize?: number;
}

export interface UploadDocumentPayload {
  file: File;
  relatedEntityName: string;
  relatedEntityId?: string;
  relatedEntityReference?: string;
  title?: string;
  category?: string;
  description?: string;
  classification?: DocumentClassification;
  expiryDate?: string;
}

export interface UpdateDocumentStatusPayload {
  status: DocumentStatus;
  remarks?: string;
}

@Injectable({ providedIn: 'root' })
export class DocumentsService {
  constructor(private apiService: ApiService) {}

  getAll(params?: GetDocumentsParams): Observable<ApiResponseModel<PaginatedDocumentsResponse>> {
    const query: Record<string, unknown> = {};
    if (params) {
      if (params.searchTerm?.trim()) query['searchTerm'] = params.searchTerm.trim();
      if (params.category && params.category !== 'All') query['category'] = params.category;
      if (params.entityName && params.entityName !== 'All') query['entityName'] = params.entityName;
      if (params.status && params.status !== 'All') query['status'] = params.status;
      if (params.classification && params.classification !== 'All') query['classification'] = params.classification;
      if (params.pageNumber) query['pageNumber'] = params.pageNumber;
      if (params.pageSize) query['pageSize'] = params.pageSize;
    }
    return this.apiService.get<PaginatedDocumentsResponse>(API_ENDPOINTS.DOCUMENTS.GET_ALL, query);
  }

  getSummary(): Observable<ApiResponseModel<DocumentSummaryDto>> {
    return this.apiService.get<DocumentSummaryDto>(API_ENDPOINTS.DOCUMENTS.SUMMARY);
  }

  getByEntity(entityName: string, entityId: string): Observable<ApiResponseModel<DocumentAttachmentDto[]>> {
    return this.apiService.get<DocumentAttachmentDto[]>(API_ENDPOINTS.DOCUMENTS.BY_ENTITY, {
      entityName,
      entityId
    });
  }

  getById(id: string): Observable<ApiResponseModel<DocumentAttachmentDto>> {
    return this.apiService.get<DocumentAttachmentDto>(API_ENDPOINTS.DOCUMENTS.GET_BY_ID(id));
  }

  upload(payload: UploadDocumentPayload): Observable<ApiResponseModel<string>> {
    const formData = new FormData();
    formData.append('File', payload.file);
    formData.append('RelatedEntityName', payload.relatedEntityName || 'General');
    if (payload.relatedEntityId) {
      formData.append('RelatedEntityId', payload.relatedEntityId);
    }
    if (payload.relatedEntityReference?.trim()) {
      formData.append('RelatedEntityReference', payload.relatedEntityReference.trim());
    }
    if (payload.title?.trim()) {
      formData.append('Title', payload.title.trim());
    }
    if (payload.category?.trim()) {
      formData.append('Category', payload.category.trim());
    }
    if (payload.description?.trim()) {
      formData.append('Description', payload.description.trim());
    }
    if (payload.classification) {
      formData.append('Classification', payload.classification);
    }
    if (payload.expiryDate) {
      formData.append('ExpiryDate', payload.expiryDate);
    }
    return this.apiService.post<string>(API_ENDPOINTS.DOCUMENTS.UPLOAD, formData);
  }

  updateStatus(id: string, payload: UpdateDocumentStatusPayload): Observable<ApiResponseModel<unknown>> {
    return this.apiService.patch<unknown>(API_ENDPOINTS.DOCUMENTS.UPDATE_STATUS(id), payload);
  }

  delete(id: string): Observable<ApiResponseModel<unknown>> {
    return this.apiService.delete<unknown>(API_ENDPOINTS.DOCUMENTS.DELETE(id));
  }

  download(id: string, inline = false): Observable<Blob> {
    return this.apiService.getBlob(
      API_ENDPOINTS.DOCUMENTS.DOWNLOAD(id),
      inline ? { inline: true } : undefined
    );
  }
}
