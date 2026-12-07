import { Injectable } from '@angular/core';
import { Observable, map, catchError, of } from 'rxjs';
import { ApiService } from '../../../../core/services/api.service';
import { ApiResponseModel } from '../../../../core/models/api-response.model';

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
  fromTo: string;
  items: number;
  qty: number;
  unitPrice?: number;  
  totalValue?: number;
  status: 'completed' | 'in-progress' | 'pending';
  transferNumber?: string;
}

@Injectable({
  providedIn: 'root'
})
export class StockTransferService {
  constructor(private apiService: ApiService) {}

  getWarehouses(): Observable<ApiResponseModel<any[]>> {
    return this.apiService.get<any[]>('Warehouses', { isActive: true });
  }

  getItemsInWarehouse(warehouseId: string): Observable<ApiResponseModel<TransferItem[]>> {
    return this.apiService.get<unknown>('InventoryStock', {
      warehouseId,
      pageSize: 200
    }).pipe(
      map((res: any) => {
        const raw = res?.data;
        const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
        const items = list
          .filter((item: any) => Number(item.currentQuantity ?? item.currentStock ?? 0) > 0)
          .map((item: any) => ({
            sku: item.sku || '',
            itemId: item.itemId || item.id || '',
            name: item.itemName || 'Item',
            available: Number(item.currentQuantity ?? item.currentStock ?? 0),
            toTransfer: 0,
            price: Number(item.unitPrice ?? 0)
          }));
        return { success: true, message: '', data: items, statusCode: 200 } as ApiResponseModel<TransferItem[]>;
      }),
      catchError(() => {
        return of({
          success: true,
          message: 'No items found in selected warehouse',
          data: [],
          statusCode: 200
        } as ApiResponseModel<TransferItem[]>);
      })
    );
  }

  createTransfer(request: StockTransferRequest): Observable<ApiResponseModel<StockTransferResponse>> {
    return this.apiService.post<StockTransferResponse>('TransferRecords', request);
  }

  getTransferHistory(filters?: {
    fromWarehouseId?: string;
    toWarehouseId?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
  }): Observable<ApiResponseModel<TransferHistory[]>> {
    return this.apiService.get<unknown>('TransferRecords', { pageSize: 50 }).pipe(
      map((res: any) => {
        const raw = res?.data;
        const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
        const history: TransferHistory[] = list.map((t: any) => ({
          id: t.id || '',
          date: t.transferDate ? new Date(t.transferDate).toLocaleDateString() : new Date().toLocaleDateString(),
          fromTo: `${t.fromLocation || 'Warehouse'} → ${t.toLocation || 'Warehouse'}`,
          items: 1,
          qty: Number(t.quantity || 1),
          unitPrice: Number(t.unitPrice || 0),
          totalValue: Number(t.totalValue ?? (Number(t.quantity || 1) * Number(t.unitPrice || 0))),
          status: (t.status?.toLowerCase() === 'completed' ? 'completed' : t.status?.toLowerCase() === 'inprogress' ? 'in-progress' : 'pending'),
          transferNumber: t.transferNumber || `TR-${t.id?.slice(0, 8)}`,
        }));
        return { success: true, message: '', data: history, statusCode: 200 };
      }),
      catchError(() => {
        return of({
          success: true,
          message: 'No transfer history records found',
          data: [],
          statusCode: 200,
        } as ApiResponseModel<TransferHistory[]>);
      })
    );
  }

  getTransferById(id: string): Observable<ApiResponseModel<any>> {
    return this.apiService.get<any>(`StockTransfers/${id}`);
  }

  cancelTransfer(id: string): Observable<ApiResponseModel<any>> {
    return this.apiService.put<any>(`StockTransfers/${id}`, { status: 'cancelled' });
  }
}
