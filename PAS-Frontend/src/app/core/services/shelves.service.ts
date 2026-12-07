import { Injectable } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { ApiService } from './api.service';
import { ApiResponse } from '../../types/api-response.type';
import { normalizePasListResponse, toCamelCaseDeep, unwrapPasEnvelope } from '../utils/pas-api-json.util';

/** Shelf Location from GET /api/ShelfLocations */
export interface ShelfLocationDto {
  id: string;
  shelfCode: string;
  shelfName: string;
  warehouseId: string;
  warehouseName: string;
  aisle: string;
  rack?: string;
  shelfNumber?: string;
  section?: string;
  level?: string;
  position?: string;
  zone?: string;
  binType?: string;
  fullAddress?: string;
  qrCodeValue?: string;
  capacity: number;
  itemCount?: number;
  totalQuantity?: number;
  currentUtilization?: number;
  isActive: boolean;
  description?: string;
  createdAt: string;
  updatedAt?: string;
}

/** POST /api/ShelfLocations — CreateShelfLocationCommand */
export interface CreateShelfLocationRequest {
  warehouseId: string;
  aisle?: string;
  rack?: string;
  shelfNumber?: string;
  zone?: string;
  binType?: string;
  capacity?: number;
  shelfCode?: string;
  shelfName?: string;
  section?: string;
  level?: string;
  position?: string;
  description?: string;
}

/** PUT /api/ShelfLocations/{id} — UpdateShelfLocationCommand */
export interface UpdateShelfLocationRequest {
  id: string;
  warehouseId?: string;
  aisle?: string;
  rack?: string;
  shelfNumber?: string;
  zone?: string;
  binType?: string;
  capacity?: number;
  isActive: boolean;
  shelfCode?: string;
  shelfName?: string;
  section?: string;
  level?: string;
  position?: string;
  description?: string;
}

@Injectable({ providedIn: 'root' })
export class ShelvesService {
  constructor(private apiService: ApiService) {}

  private normalizeShelfItem(raw: any): ShelfLocationDto {
    const aisle = String(raw?.aisle || '');
    const rack = String(raw?.rack || raw?.section || '');
    const shelfNumber = String(raw?.shelfNumber || raw?.level || '');
    const fullAddress = String(raw?.fullAddress || [aisle, rack, shelfNumber].filter(Boolean).join('-'));
    const shelfCode = String(raw?.binType || raw?.shelfCode || fullAddress || '');
    const shelfName = String(raw?.zone || raw?.shelfName || fullAddress || shelfCode || '');
    const totalQuantity = Number(raw?.totalQuantity ?? raw?.currentQuantity ?? raw?.currentUtilization ?? 0) || 0;
    return {
      ...raw,
      id: String(raw?.id || ''),
      warehouseId: String(raw?.warehouseId || ''),
      warehouseName: String(raw?.warehouseName || ''),
      aisle,
      rack,
      shelfNumber,
      section: rack,
      level: shelfNumber,
      zone: String(raw?.zone || ''),
      binType: String(raw?.binType || ''),
      fullAddress,
      shelfCode,
      shelfName,
      description: String(raw?.description || raw?.zone || ''),
      capacity: Number(raw?.capacity ?? 0) || 0,
      itemCount: Number(raw?.itemCount ?? raw?.currentItemCount ?? 0) || 0,
      totalQuantity,
      currentUtilization: totalQuantity,
      isActive: raw?.isActive !== false,
      createdAt: String(raw?.createdAt || ''),
    };
  }

  getAll(params?: {
    warehouseId?: string;
    searchTerm?: string;
    isActive?: boolean;
    pageNumber?: number;
    pageSize?: number;
  }): Observable<ApiResponse<ShelfLocationDto[]>> {
    return this.apiService.get<unknown>('ShelfLocations', params).pipe(
      map((raw) => {
        const res = normalizePasListResponse<any>(raw);
        return {
          ...res,
          data: (res.data || []).map((item) => this.normalizeShelfItem(item)),
        };
      }),
      catchError(() => {
        return of({
          success: true,
          message: '',
          data: [],
          statusCode: 200,
        } as ApiResponse<ShelfLocationDto[]>);
      }),
    );
  }

  getById(id: string): Observable<ApiResponse<ShelfLocationDto>> {
    return this.apiService.get<unknown>(`ShelfLocations/${id}`).pipe(
      map((raw) => {
        const res = this.normalizeEnvelope<any>(raw);
        return {
          ...res,
          data: res.data ? this.normalizeShelfItem(res.data) : (undefined as unknown as ShelfLocationDto),
        };
      }),
    );
  }

  create(data: CreateShelfLocationRequest | Record<string, any>): Observable<ApiResponse<string>> {
    const payload =
      data && 'aisle' in data && data.aisle
        ? data
        : {
            warehouseId: data.warehouseId,
            aisle: (data.aisle || data.shelfCode || 'A1').trim(),
            rack: (data.rack || data.section || 'R1').trim(),
            shelfNumber: (data.shelfNumber || data.level || data.shelfCode || 'S1').trim(),
            zone: (data.zone || data.shelfName || data.description || '').trim(),
            binType: (data.binType || data.shelfCode || '').trim(),
            capacity: Number(data.capacity ?? 100) || 100,
          };
    return this.apiService.post<unknown>('ShelfLocations', payload).pipe(
      map((raw) => this.normalizeEnvelope<string>(raw)),
    );
  }

  update(data: (UpdateShelfLocationRequest | Record<string, any>) & { id: string }): Observable<ApiResponse<unknown>> {
    const payload =
      data && 'aisle' in data && data.aisle
        ? data
        : {
            id: data.id,
            aisle: (data.aisle || data.shelfCode || 'A1').trim(),
            rack: (data.rack || data.section || 'R1').trim(),
            shelfNumber: (data.shelfNumber || data.level || data.shelfCode || 'S1').trim(),
            zone: (data.zone || data.shelfName || data.description || '').trim(),
            binType: (data.binType || data.shelfCode || '').trim(),
            capacity: Number(data.capacity ?? 100) || 100,
            isActive: data.isActive,
          };
    return this.apiService.put<unknown>(`ShelfLocations/${data.id}`, payload).pipe(
      map((raw) => this.normalizeEnvelope(raw)),
    );
  }

  delete(id: string): Observable<ApiResponse<unknown>> {
    return this.apiService.delete<unknown>(`ShelfLocations/${id}`).pipe(
      map((raw) => this.normalizeEnvelope(raw)),
    );
  }

  getShelves(params?: {
    warehouseId?: string;
    searchTerm?: string;
    isActive?: boolean;
    pageNumber?: number;
    pageSize?: number;
  }): Observable<ApiResponse<ShelfLocationDto[]>> {
    return this.getAll(params);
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
