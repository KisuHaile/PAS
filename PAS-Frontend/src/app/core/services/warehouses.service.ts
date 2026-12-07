import { Injectable } from '@angular/core';
import { Observable, map, catchError, of } from 'rxjs';
import { ApiService } from './api.service';
import { ApiResponse } from '../../types/api-response.type';
import { normalizePasListResponse, toCamelCaseDeep, unwrapPasEnvelope } from '../utils/pas-api-json.util';

/** Warehouse from GET /api/Warehouses */
export interface WarehouseDto {
  id: string;
  warehouseName: string;
  warehouseCode: string;
  location: string;
  description?: string;
  isActive: boolean;
  capacity?: number;
  currentUtilization?: number;
  managerName?: string;
  contactNumber?: string;
  createdAt: string;
  updatedAt?: string;
}

/** POST /api/Warehouses — CreateWarehouseCommand */
export interface CreateWarehouseRequest {
  warehouseName: string;
  warehouseCode: string;
  location: string;
  description?: string;
  capacity?: number;
  managerName?: string;
  contactNumber?: string;
}

/** PUT /api/Warehouses/{id} — UpdateWarehouseCommand */
export interface UpdateWarehouseRequest {
  id: string;
  warehouseName?: string;
  warehouseCode?: string;
  location?: string;
  description?: string;
  capacity?: number;
  managerName?: string;
  contactNumber?: string;
  isActive: boolean;
}

@Injectable({ providedIn: 'root' })
export class WarehousesService {
  constructor(private apiService: ApiService) {}

  getAll(params?: {
    searchTerm?: string;
    isActive?: boolean;
    pageNumber?: number;
    pageSize?: number;
  }): Observable<ApiResponse<WarehouseDto[]>> {
    return this.apiService.get<unknown>('Warehouses', params).pipe(
      map((raw) => normalizePasListResponse<WarehouseDto>(raw)),
    );
  }

  getById(id: string): Observable<ApiResponse<WarehouseDto>> {
    return this.apiService.get<unknown>(`Warehouses/${id}`).pipe(
      map((raw) => this.normalizeEnvelope<WarehouseDto>(raw)),
    );
  }

  create(data: CreateWarehouseRequest): Observable<ApiResponse<string>> {
    return this.apiService.post<unknown>('Warehouses', data).pipe(
      map((raw) => this.normalizeEnvelope<string>(raw)),
    );
  }

  update(data: UpdateWarehouseRequest): Observable<ApiResponse<unknown>> {
    return this.apiService.put<unknown>(`Warehouses/${data.id}`, data).pipe(
      map((raw) => this.normalizeEnvelope(raw)),
    );
  }

  delete(id: string): Observable<ApiResponse<unknown>> {
    return this.apiService.delete<unknown>(`Warehouses/${id}`).pipe(
      map((raw) => this.normalizeEnvelope(raw)),
    );
  }

  private normalizeEnvelope<T>(raw: unknown): ApiResponse<T> {
    const env = unwrapPasEnvelope<unknown>(raw);
    const data =
      env.data !== undefined && env.data !== null
        ? (typeof env.data === 'object' ? toCamelCaseDeep<T>(env.data) : (env.data as T))
        : (undefined as unknown as T);
    return {
      success: env.success,
      message: env.message ?? '',
      data,
      statusCode: env.statusCode ?? 0,
    };
  }
}