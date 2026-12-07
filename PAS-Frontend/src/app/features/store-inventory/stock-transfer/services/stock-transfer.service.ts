import { Injectable } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { ApiService } from '../../../../core/services/api.service';
import { ApiResponseModel } from '../../../../core/models/api-response.model';
import { normalizePasListResponse, unwrapPasEnvelope } from '../../../../core/utils/pas-api-json.util';

export interface TransferItem {
  sku: string;
  itemId: string;
  name: string;
  available: number;
  toTransfer: number;
  price?: number;
}

export interface StockTransferRequest {
  fromWarehouseId: string;
  toWarehouseId: string;
  toWarehouseName?: string;
  items: Array<{
    itemId: string;
    quantity: number;
  }>;
  reason: string;
  requiredByDate: string;
  notes?: string;
}

export interface StockTransferResponse {
  id: string;
  transferNumber: string;
  status: 'pending' | 'in-progress' | 'completed' | 'cancelled';
  createdAt: string;
  estimatedDate: string;
}

export interface TransferHistory {
  id: string;
  date: string;
  rawDate?: string;
  fromTo: string;
  items: number;
  qty: number;
  status: 'completed' | 'in-progress' | 'pending';
  transferNumber?: string;
  itemName?: string;
  estimatedValue?: number;
}

@Injectable({
  providedIn: 'root'
})
export class StockTransferService {
  constructor(private apiService: ApiService) {}

  // Get warehouses
  getWarehouses(): Observable<ApiResponseModel<any[]>> {
    return this.apiService.get<unknown>('Warehouses', { isActive: true, pageSize: 200 }).pipe(
      map((raw) => normalizePasListResponse<any>(raw) as unknown as ApiResponseModel<any[]>),
    );
  }

  // Get items in warehouse
  getItemsInWarehouse(warehouseId: string): Observable<ApiResponseModel<TransferItem[]>> {
    return this.apiService.get<unknown>('InventoryStock', {
      warehouseId,
      pageSize: 200
    }).pipe(
      map((raw) => {
        const res = normalizePasListResponse<any>(raw);
        const items: TransferItem[] = (res.data ?? []).map((item) => {
          const available = Number(
            item.availableStock ?? item.availableQuantity ?? item.currentStock ?? item.currentQuantity ?? 0,
          ) || 0;
          return {
            sku: item.sku || '',
            itemId: item.itemId || '',
            name: item.itemName || '',
            available,
            toTransfer: 0,
            price: Number(item.unitPrice ?? 0) || 0,
          };
        });
        return {
          success: res.success,
          message: res.message,
          data: items,
          statusCode: res.statusCode ?? 200,
        } as ApiResponseModel<TransferItem[]>;
      }),
    );
  }

  private resolveDestinationLocationId(toWarehouseId: string, toWarehouseName?: string): Observable<string> {
    return this.apiService.get<unknown>('Locations').pipe(
      map((raw) => normalizePasListResponse<any>(raw).data ?? []),
      switchMap((locations) => {
        const idLower = (toWarehouseId || '').toLowerCase();
        const nameLower = (toWarehouseName || '').trim().toLowerCase();
        const existing = locations.find(
          (l: any) =>
            String(l.id || '').toLowerCase() === idLower ||
            (nameLower.length > 0 && String(l.name || '').trim().toLowerCase() === nameLower),
        );
        if (existing?.id) {
          return of(String(existing.id));
        }
        return this.apiService
          .post<unknown>('Locations', {
            name: toWarehouseName || toWarehouseId,
            locationType: 'Warehouse',
            isActive: true,
          })
          .pipe(
            map((createdRaw) => {
              const unwrapped = unwrapPasEnvelope<string>(createdRaw);
              return String(unwrapped.data || '');
            }),
          );
      }),
    );
  }

  // Create stock transfer via POST /api/TransferRecords
  createTransfer(request: StockTransferRequest): Observable<ApiResponseModel<StockTransferResponse>> {
    if (!request.items || request.items.length === 0) {
      return of({
        success: false,
        message: 'No items selected for transfer.',
        data: {} as StockTransferResponse,
        statusCode: 400,
      } as ApiResponseModel<StockTransferResponse>);
    }

    return this.resolveDestinationLocationId(request.toWarehouseId, request.toWarehouseName).pipe(
      switchMap((toLocationId) => {
        if (!toLocationId) {
          return of({
            success: false,
            message: 'Unable to resolve destination location.',
            data: {} as StockTransferResponse,
            statusCode: 400,
          } as ApiResponseModel<StockTransferResponse>);
        }

        const calls = request.items.map((item) =>
          this.apiService.post<unknown>('TransferRecords', {
            itemId: item.itemId,
            quantity: item.quantity,
            toLocationId,
            reason: request.reason,
            remarks: request.notes || `Required by ${request.requiredByDate}`,
          }),
        );

        return forkJoin(calls).pipe(
          map((responses) => {
            const first = unwrapPasEnvelope<string>(responses[0]);
            const allOk = responses.every((r) => unwrapPasEnvelope(r).success !== false);
            return {
              success: allOk,
              message: first.message || (allOk ? 'Transfer created successfully' : 'Some items failed to transfer'),
              data: {
                id: String(first.data || ''),
                transferNumber: '',
                status: 'pending',
                createdAt: new Date().toISOString(),
                estimatedDate: request.requiredByDate,
              } as StockTransferResponse,
              statusCode: first.statusCode ?? 200,
            } as ApiResponseModel<StockTransferResponse>;
          }),
        );
      }),
      catchError((error: any) => {
        return of({
          success: false,
          message: error?.error?.message || error?.message || 'Failed to create transfer',
          data: {} as StockTransferResponse,
          statusCode: error?.status || 500,
        } as ApiResponseModel<StockTransferResponse>);
      }),
    );
  }

  // Get transfer history via GET /api/TransferRecords
  getTransferHistory(filters?: {
    fromLocationId?: string;
    toLocationId?: string;
    fromDate?: string;
    toDate?: string;
  }): Observable<ApiResponseModel<TransferHistory[]>> {
    return this.apiService.get<unknown>('TransferRecords', { pageSize: 200, ...filters }).pipe(
      map((raw) => {
        const res = normalizePasListResponse<any>(raw);
        const history: TransferHistory[] = (res.data ?? []).map((transfer) => {
          const rawStatus = String(transfer.status || 'Pending').toLowerCase();
          const status: TransferHistory['status'] =
            rawStatus.includes('complet') || rawStatus.includes('approv') || rawStatus.includes('receiv')
              ? 'completed'
              : rawStatus.includes('progress') || rawStatus.includes('transit')
                ? 'in-progress'
                : 'pending';

          const rawDate = String(transfer.transferDate || transfer.createdAt || '');
          const fromLoc = transfer.fromLocation || transfer.fromLocationName || 'Source';
          const toLoc = transfer.toLocation || transfer.toLocationName || 'Destination';

          return {
            id: String(transfer.id || ''),
            date: rawDate ? new Date(rawDate).toLocaleDateString() : '\u2014',
            rawDate,
            fromTo: `${fromLoc} → ${toLoc}`,
            items: 1,
            qty: Number(transfer.quantity) || 0,
            status,
            transferNumber: String(transfer.transferNumber || ''),
            itemName: String(transfer.itemName || ''),
          };
        });
        return {
          success: res.success,
          message: res.message,
          data: history,
          statusCode: res.statusCode ?? 200,
        } as ApiResponseModel<TransferHistory[]>;
      }),
    );
  }

  // Get transfer by ID
  getTransferById(id: string): Observable<ApiResponseModel<any>> {
    return this.apiService.get<any>(`TransferRecords/${id}`);
  }
}
