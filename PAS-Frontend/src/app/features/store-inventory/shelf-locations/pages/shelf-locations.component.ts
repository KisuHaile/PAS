import { Component, DestroyRef, signal, computed, inject, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ShelvesService, ShelfLocationDto } from '../../../../core/services/shelves.service';
import { WarehousesService, WarehouseDto } from '../../../../core/services/warehouses.service';
import { InventoryService } from '../../../../core/services/inventory.service';
import { ItemMasterService, ItemMaster } from '../../../../core/services/item-master.service';
import { SignalRService } from '../../../../core/services/signalr.service';

interface ShelfDisplay {
  id: string;
  shelfCode: string;
  shelfName: string;
  warehouseId: string;
  warehouseName: string;
  aisle: string;
  section: string;
  level: string;
  position: string;
  items: number;
  value: number;
  capacity: number;
  occupancy: number;
  isActive: boolean;
  description: string;
  createdAt: string;
  updatedAt: string;
}

interface ShelfForm {
  shelfCode: string;
  shelfName: string;
  warehouseId: string;
  aisle: string;
  section: string;
  level: string;
  position: string;
  capacity: number;
  description: string;
  isActive: boolean;
}

interface ShelfItem {
  name: string;
  sku: string;
  quantity: number;
  unit: string;
}

type ModalMode = 'add-edit' | 'detail' | 'delete' | 'add-item' | null;

@Component({
  selector: 'app-shelf-locations',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './shelf-locations.component.html',
  styleUrls: ['./shelf-locations.component.scss'],
})
export class ShelfLocationsComponent {
  private readonly shelvesService = inject(ShelvesService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly inventoryService = inject(InventoryService);
  private readonly itemMasterService = inject(ItemMasterService);
  private readonly signalRService = inject(SignalRService);
  private readonly destroyRef = inject(DestroyRef);

  searchTerm = signal('');
  selectedWarehouseId = signal('');
  aisleFilter = signal('All');
  occupancyFilter = signal('All');
  page = signal(1);
  pageSize = 10;
  isLoading = signal(false);
  loadError = signal<string | null>(null);
  notification = signal<{ type: string; message: string } | null>(null);
  showModal = signal(false);
  modalMode = signal<ModalMode>(null);
  selectedShelf = signal<ShelfDisplay | null>(null);
  shelfToDelete = signal<ShelfDisplay | null>(null);

  occupancyOptions = ['All', 'Empty', 'Low', 'Medium', 'Full'];
  warehouseOptions = signal<WarehouseDto[]>([]);
  catalogItems = signal<ItemMaster[]>([]);
  savingItem = signal(false);

  addItemForm = {
    itemId: '',
    quantity: 1,
    batchNumber: '',
    remarks: '',
  };

  modalForm: ShelfForm = {
    shelfCode: '',
    shelfName: '',
    warehouseId: '',
    aisle: '',
    section: '',
    level: '',
    position: '',
    capacity: 100,
    description: '',
    isActive: true,
  };

  formErrors = signal<Record<string, string>>({});

  shelves = signal<ShelfDisplay[]>([]);
  detailItems = signal<ShelfItem[]>([]);

  totalShelves = computed(() => this.shelves().length);
  totalItems = computed(() => this.shelves().reduce((sum, s) => sum + s.items, 0));
  totalValue = computed(() => this.shelves().reduce((sum, s) => sum + s.value, 0));
  avgOccupancy = computed(() => {
    const list = this.shelves();
    if (list.length === 0) return 0;
    return Math.round(list.reduce((sum, s) => sum + s.occupancy, 0) / list.length);
  });
  emptyShelves = computed(() => this.shelves().filter(s => s.items === 0).length);
  warehousesCovered = computed(() => {
    const ids = new Set(this.shelves().map(s => s.warehouseId));
    return ids.size;
  });

  occupancyDistribution = computed(() => {
    const list = this.shelves();
    const empty = list.filter(s => s.occupancy === 0).length;
    const low = list.filter(s => s.occupancy > 0 && s.occupancy <= 30).length;
    const medium = list.filter(s => s.occupancy > 30 && s.occupancy <= 70).length;
    const full = list.filter(s => s.occupancy > 70).length;
    const total = list.length || 1;
    return { empty, low, medium, full, total };
  });

  warehouseShelfCount = computed(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const s of this.shelves()) {
      if (!map.has(s.warehouseId)) {
        map.set(s.warehouseId, { name: s.warehouseName, count: 0 });
      }
      map.get(s.warehouseId)!.count++;
    }
    return Array.from(map.values());
  });

  aisleOptions = computed(() => {
    const aisles = [...new Set(this.shelves().map(s => s.aisle).filter(a => a && a !== '—'))];
    aisles.sort((a, b) => a.localeCompare(b));
    return ['All', ...aisles];
  });

  filteredShelves = computed(() => {
    const search = this.searchTerm().toLowerCase();
    const warehouseId = this.selectedWarehouseId();
    const aisle = this.aisleFilter();
    const occFilter = this.occupancyFilter();
    return this.shelves().filter(s => {
      const label = `${s.shelfCode} ${s.shelfName} ${s.aisle} ${s.section}`.toLowerCase();
      const matchesSearch = !search || label.includes(search);
      const matchesWarehouse = !warehouseId || s.warehouseId === warehouseId;
      const matchesAisle = aisle === 'All' || s.aisle === aisle;
      let matchesOcc = true;
      if (occFilter === 'Empty') matchesOcc = s.occupancy === 0;
      else if (occFilter === 'Low') matchesOcc = s.occupancy > 0 && s.occupancy <= 30;
      else if (occFilter === 'Medium') matchesOcc = s.occupancy > 30 && s.occupancy <= 70;
      else if (occFilter === 'Full') matchesOcc = s.occupancy > 70;
      return matchesSearch && matchesWarehouse && matchesAisle && matchesOcc;
    });
  });

  totalPages = computed(() => Math.max(1, Math.ceil(this.filteredShelves().length / this.pageSize)));

  pagedShelves = computed(() => {
    const start = (this.page() - 1) * this.pageSize;
    return this.filteredShelves().slice(start, start + this.pageSize);
  });

  currentShelfCode = computed(() => {
    const s = this.selectedShelf();
    return s ? `${s.aisle}-${s.section}-${s.level}` : '';
  });

  detailTotalItems = computed(() => this.detailItems().reduce((sum, i) => sum + i.quantity, 0));

  constructor() {
    effect(() => {
      if (this.notification()) {
        setTimeout(() => this.notification.set(null), 4000);
      }
    });
    this.loadData();
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (['ShelfLocation', 'Warehouse', 'InventoryStock', 'ItemMaster', 'ReceivingNote', 'StoreIssueVoucher'].includes(evt.entityType)) {
          this.loadData();
        }
      });
  }

  loadData(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.warehousesService.getAll().subscribe({
      next: (res) => {
        const list = Array.isArray(res.data) ? res.data : [];
        this.warehouseOptions.set(list);
        this.loadShelves();
      },
      error: () => {
        this.warehouseOptions.set([]);
        this.loadShelves();
      },
    });
  }

  loadShelves(): void {
    this.shelvesService.getAll({ pageSize: 200 }).subscribe({
      next: (res) => {
        const dtoList = Array.isArray(res.data) ? res.data : [];
        const rows = dtoList.map(d => this.mapDtoToDisplay(d));
        this.shelves.set(rows);
        if (res.success === false) {
          this.loadError.set(res.message || 'Failed to load shelf locations.');
        }
        this.isLoading.set(false);
        this.page.set(1);
      },
      error: (err) => {
        this.isLoading.set(false);
        let msg = 'Failed to reach the server.';
        if (err instanceof HttpErrorResponse) {
          if (err.status === 0) {
            msg = 'Cannot reach the API (network). Is the backend running on port 5028?';
          } else {
            msg = `HTTP ${err.status}: ${err.message || 'request failed'}.`;
          }
        }
        this.shelves.set([]);
        this.loadError.set(msg);
      },
    });
  }

  private mapDtoToDisplay(d: ShelfLocationDto): ShelfDisplay {
    const cap = d.capacity && d.capacity > 0 ? d.capacity : 0;
    const items = Number(d.totalQuantity ?? d.currentUtilization ?? 0) || 0;
    const occupancy = cap > 0 ? Math.min(100, Math.round((items / cap) * 100)) : (items > 0 ? 100 : 0);
    const value = items * 1500;
    return {
      id: d.id,
      shelfCode: d.shelfCode || d.fullAddress || '',
      shelfName: d.shelfName || d.fullAddress || '',
      warehouseId: d.warehouseId || '',
      warehouseName: d.warehouseName || '',
      aisle: d.aisle || '—',
      section: d.rack || d.section || '—',
      level: d.shelfNumber || d.level || '—',
      position: d.position || '—',
      items,
      value,
      capacity: cap,
      occupancy,
      isActive: d.isActive,
      description: d.description || '',
      createdAt: d.createdAt || new Date().toISOString(),
      updatedAt: d.updatedAt || '',
    };
  }

  getOccupancyColor(occ: number): string {
    if (occ >= 80) return '#dc2626';
    if (occ >= 60) return '#f59e0b';
    if (occ >= 30) return '#10b981';
    return '#6b7280';
  }

  getOccupancyLevel(occ: number): string {
    if (occ === 0) return 'Empty';
    if (occ <= 30) return 'Low';
    if (occ <= 70) return 'Medium';
    return 'Full';
  }

  getOccupancyBadgeClass(occ: number): string {
    if (occ === 0) return 'badge-empty';
    if (occ <= 30) return 'badge-low';
    if (occ <= 70) return 'badge-medium';
    return 'badge-full';
  }

  getStatusIcon(active: boolean): string {
    return active ? 'bi-check-circle-fill' : 'bi-x-circle-fill';
  }

  getStatusBadgeClass(active: boolean): string {
    return active ? 'badge-active' : 'badge-inactive';
  }

  getStatusLabel(active: boolean): string {
    return active ? 'Active' : 'Inactive';
  }

  donutPercent(key: 'empty' | 'low' | 'medium' | 'full'): number {
    const dist = this.occupancyDistribution();
    return Math.round((dist[key] / dist.total) * 100);
  }

  donutOffset(key: 'empty' | 'low' | 'medium' | 'full'): number {
    const order: Array<'empty' | 'low' | 'medium' | 'full'> = ['empty', 'low', 'medium', 'full'];
    let offset = 25;
    for (const k of order) {
      if (k === key) break;
      offset -= this.donutPercent(k);
    }
    return offset;
  }

  chartMaxShelfCount(): number {
    const counts = this.warehouseShelfCount();
    if (counts.length === 0) return 10;
    return Math.max(...counts.map(c => c.count), 10);
  }

  barWidth(count: number): number {
    const max = this.chartMaxShelfCount();
    return max > 0 ? Math.round((count / max) * 100) : 0;
  }

  onSearchChange(value: string): void {
    this.searchTerm.set(value);
    this.page.set(1);
  }

  onWarehouseChange(id: string): void {
    this.selectedWarehouseId.set(id);
    this.page.set(1);
  }

  onAisleFilterChange(value: string): void {
    this.aisleFilter.set(value);
    this.page.set(1);
  }

  onOccupancyFilterChange(value: string): void {
    this.occupancyFilter.set(value);
    this.page.set(1);
  }

  clearFilters(): void {
    this.searchTerm.set('');
    this.selectedWarehouseId.set('');
    this.aisleFilter.set('All');
    this.occupancyFilter.set('All');
    this.page.set(1);
  }

  goToPage(p: number): void {
    if (p >= 1 && p <= this.totalPages()) {
      this.page.set(p);
    }
  }

  private resetForm(): void {
    this.modalForm = {
      shelfCode: '',
      shelfName: '',
      warehouseId: this.warehouseOptions()[0]?.id || '',
      aisle: '',
      section: '',
      level: '',
      position: '',
      capacity: 100,
      description: '',
      isActive: true,
    };
  }

  openAddModal(): void {
    this.selectedShelf.set(null);
    this.resetForm();
    this.formErrors.set({});
    this.modalMode.set('add-edit');
    this.showModal.set(true);
  }

  openEditModal(shelf: ShelfDisplay): void {
    this.selectedShelf.set(shelf);
    this.modalForm = {
      shelfCode: shelf.shelfCode,
      shelfName: shelf.shelfName,
      warehouseId: shelf.warehouseId,
      aisle: shelf.aisle === '—' ? '' : shelf.aisle,
      section: shelf.section === '—' ? '' : shelf.section,
      level: shelf.level === '—' ? '' : shelf.level,
      position: shelf.position === '—' ? '' : shelf.position,
      capacity: shelf.capacity || 100,
      description: shelf.description,
      isActive: shelf.isActive,
    };
    this.formErrors.set({});
    this.modalMode.set('add-edit');
    this.showModal.set(true);
  }

  openDetailModal(shelf: ShelfDisplay): void {
    this.selectedShelf.set(shelf);
    this.detailItems.set([]);
    this.modalMode.set('detail');
    this.showModal.set(true);
    this.inventoryService.getStockByShelf(shelf.id).subscribe({
      next: (res) => {
        const list = Array.isArray(res.data) ? res.data : [];
        this.detailItems.set(list.map(st => ({
          name: st.itemName || 'Unknown',
          sku: st.sku || '—',
          quantity: Number(st.currentQuantity ?? st.currentStock) || 0,
          unit: st.unitOfMeasure || 'pcs',
        })));
      },
      error: () => this.detailItems.set([]),
    });
  }

  openAddItemModal(shelf: ShelfDisplay): void {
    this.selectedShelf.set(shelf);
    this.addItemForm = {
      itemId: '',
      quantity: 1,
      batchNumber: '',
      remarks: '',
    };
    this.formErrors.set({});
    this.modalMode.set('add-item');
    this.showModal.set(true);
    this.itemMasterService.getItemMasters(1, 200).subscribe({
      next: (res) => {
        const d = res.data as any;
        const items: ItemMaster[] = Array.isArray(d) ? d : (d?.items || []);
        this.catalogItems.set(items);
        if (items.length > 0 && !this.addItemForm.itemId) {
          this.addItemForm.itemId = String(items[0].id);
        }
      },
      error: () => this.catalogItems.set([]),
    });
  }

  saveAddItem(): void {
    const shelf = this.selectedShelf();
    if (!shelf) return;
    const errors: Record<string, string> = {};
    if (!this.addItemForm.itemId) errors['itemId'] = 'Select an item';
    if (!this.addItemForm.quantity || this.addItemForm.quantity < 1) {
      errors['quantity'] = 'Quantity must be at least 1';
    }
    this.formErrors.set(errors);
    if (Object.keys(errors).length > 0) return;

    this.savingItem.set(true);
    this.inventoryService.assignStockToShelf({
      itemId: this.addItemForm.itemId,
      shelfId: shelf.id,
      quantity: Number(this.addItemForm.quantity),
      batchNumber: this.addItemForm.batchNumber.trim() || undefined,
      remarks: this.addItemForm.remarks.trim() || undefined,
    }).subscribe({
      next: (res) => {
        this.savingItem.set(false);
        if (res.success) {
          this.signalRService.notifyLocalChange('InventoryStock', 'updated', shelf.id);
          this.notification.set({ type: 'success', message: `Added ${this.addItemForm.quantity} unit(s) to shelf "${shelf.shelfCode}".` });
          this.closeModal();
          this.loadShelves();
        } else {
          this.notification.set({ type: 'error', message: res.message || 'Failed to add item to shelf.' });
        }
      },
      error: (err: HttpErrorResponse) => {
        this.savingItem.set(false);
        this.notification.set({ type: 'error', message: err.error?.message || 'Failed to add item to shelf.' });
      },
    });
  }

  openDeleteModal(shelf: ShelfDisplay): void {
    this.shelfToDelete.set(shelf);
    this.modalMode.set('delete');
    this.showModal.set(true);
  }

  closeModal(): void {
    this.showModal.set(false);
    this.modalMode.set(null);
    this.selectedShelf.set(null);
    this.shelfToDelete.set(null);
    this.detailItems.set([]);
    this.formErrors.set({});
  }

  validateForm(): boolean {
    const errors: Record<string, string> = {};
    if (!this.modalForm.shelfCode.trim()) errors['shelfCode'] = 'Shelf code is required';
    if (!this.modalForm.shelfName.trim()) errors['shelfName'] = 'Shelf name is required';
    if (!this.modalForm.warehouseId) errors['warehouseId'] = 'Warehouse is required';
    if (!this.modalForm.aisle.trim()) errors['aisle'] = 'Aisle is required';
    if (!this.modalForm.section.trim()) errors['section'] = 'Section is required';
    if (!this.modalForm.level.trim()) errors['level'] = 'Level is required';
    if (this.modalForm.capacity <= 0) errors['capacity'] = 'Capacity must be greater than 0';
    this.formErrors.set(errors);
    return Object.keys(errors).length === 0;
  }

  saveShelf(): void {
    if (!this.validateForm()) return;
    const editing = this.selectedShelf();
    if (editing) {
      this.shelvesService.update({
        id: editing.id,
        aisle: this.modalForm.aisle.trim(),
        rack: this.modalForm.section.trim(),
        shelfNumber: this.modalForm.level.trim(),
        zone: this.modalForm.shelfName.trim() || this.modalForm.description.trim() || undefined,
        binType: this.modalForm.shelfCode.trim(),
        capacity: Number(this.modalForm.capacity) || 100,
        isActive: this.modalForm.isActive,
      }).subscribe({
        next: (res) => {
          if (res.success) {
            this.signalRService.notifyLocalChange('ShelfLocation', 'updated', editing.id);
            this.notification.set({ type: 'success', message: `Shelf "${this.modalForm.shelfCode}" updated successfully.` });
            this.closeModal();
            this.loadShelves();
          } else {
            this.notification.set({ type: 'error', message: res.message || 'Failed to update shelf.' });
          }
        },
        error: (err: HttpErrorResponse) => {
          this.notification.set({ type: 'error', message: err.error?.message || 'Error updating shelf.' });
        }
      });
    } else {
      this.shelvesService.create({
        warehouseId: this.modalForm.warehouseId,
        aisle: this.modalForm.aisle.trim(),
        rack: this.modalForm.section.trim(),
        shelfNumber: this.modalForm.level.trim(),
        zone: this.modalForm.shelfName.trim() || this.modalForm.description.trim() || undefined,
        binType: this.modalForm.shelfCode.trim(),
        capacity: Number(this.modalForm.capacity) || 100,
      }).subscribe({
        next: (res) => {
          if (res.success) {
            this.signalRService.notifyLocalChange('ShelfLocation', 'created', String(res.data ?? ''));
            this.notification.set({ type: 'success', message: `Shelf "${this.modalForm.shelfCode}" created successfully.` });
            this.closeModal();
            this.loadShelves();
          } else {
            this.notification.set({ type: 'error', message: res.message || 'Failed to create shelf.' });
          }
        },
        error: (err: HttpErrorResponse) => {
          this.notification.set({ type: 'error', message: err.error?.message || 'Error creating shelf.' });
        }
      });
    }
  }

  confirmDelete(): void {
    const shelf = this.shelfToDelete();
    if (!shelf) return;
    this.shelvesService.delete(shelf.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.signalRService.notifyLocalChange('ShelfLocation', 'deleted', shelf.id);
          this.notification.set({ type: 'success', message: `Shelf "${shelf.shelfCode}" deleted successfully.` });
          this.closeModal();
          this.loadShelves();
        } else {
          this.notification.set({ type: 'error', message: res.message || 'Failed to delete shelf.' });
          this.closeModal();
        }
      },
      error: (err: HttpErrorResponse) => {
        this.notification.set({ type: 'error', message: err.error?.message || 'Error deleting shelf.' });
        this.closeModal();
      }
    });
  }

  exportCSV(): void {
    const shelves = this.filteredShelves();
    if (shelves.length === 0) {
      this.notification.set({ type: 'warning', message: 'No shelves to export.' });
      return;
    }
    const header = 'Shelf Code,Name,Warehouse,Aisle,Section,Level,Position,Items,Value,Capacity,Occupancy %,Status,Created';
    const rows = shelves.map(s =>
      `"${s.shelfCode}","${s.shelfName}","${s.warehouseName}","${s.aisle}","${s.section}","${s.level}","${s.position}",${s.items},${s.value},${s.capacity},${s.occupancy},"${this.getStatusLabel(s.isActive)}","${s.createdAt}"`
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shelf_locations_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.notification.set({ type: 'success', message: `Exported ${shelves.length} shelf locations to CSV.` });
  }

  formatValue(value: number): string {
    if (value >= 1000000) return 'Br ' + (value / 1000000).toFixed(1) + 'M';
    if (value >= 1000) return 'Br ' + (value / 1000).toFixed(0) + 'K';
    return 'Br ' + value.toString();
  }

  formatNumber(value: number): string {
    return value.toLocaleString();
  }

  formatDate(iso: string): string {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return iso;
    }
  }

  isEditing(): boolean {
    return this.selectedShelf() !== null;
  }

  fieldError(field: string): string {
    return this.formErrors()[field] || '';
  }

  notificationIcon(type: string): string {
    const icons: Record<string, string> = {
      success: 'bi-check-circle-fill',
      warning: 'bi-exclamation-triangle-fill',
      error: 'bi-x-circle-fill',
      info: 'bi-info-circle-fill',
    };
    return icons[type] || 'bi-info-circle-fill';
  }
}
