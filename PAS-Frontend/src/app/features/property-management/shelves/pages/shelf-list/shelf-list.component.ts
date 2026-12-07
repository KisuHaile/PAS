import { Component, DestroyRef, signal, computed, inject, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ShelvesService, ShelfLocationDto } from '../../../../../core/services/shelves.service';
import { WarehousesService, WarehouseDto } from '../../../../../core/services/warehouses.service';
import { InventoryService, InventoryStockDto } from '../../../../../core/services/inventory.service';
import { ItemMasterService, ItemMaster } from '../../../../../core/services/item-master.service';
import { SignalRService } from '../../../../../core/services/signalr.service';

interface Shelf {
  id: string;
  shelfCode: string;
  shelfName: string;
  warehouseId: string;
  warehouseName: string;
  aisle: string;
  section: string;
  level: string;
  capacity: number;
  itemsCount: number;
  status: 'Empty' | 'Low' | 'Partial' | 'Full';
  description: string;
  isActive: boolean;
  createdAt: string;
}

type ModalMode = 'add-edit' | 'detail' | 'delete' | 'add-item' | null;

@Component({
  selector: 'app-shelf-list',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './shelf-list.component.html',
  styleUrls: ['./shelf-list.component.scss']
})
export class ShelfListComponent {
  private readonly shelvesService = inject(ShelvesService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly inventoryService = inject(InventoryService);
  private readonly itemMasterService = inject(ItemMasterService);
  private readonly signalRService = inject(SignalRService);
  private readonly destroyRef = inject(DestroyRef);

  selectedWarehouseId = signal('all');
  searchTerm = signal('');
  statusFilter = signal('All');
  page = signal(1);
  pageSize = 10;
  isLoading = signal(false);
  loadError = signal<string | null>(null);
  notification = signal<{ type: string; message: string } | null>(null);
  showModal = signal(false);
  modalMode = signal<ModalMode>(null);
  selectedShelf = signal<Shelf | null>(null);
  shelfToDelete = signal<Shelf | null>(null);

  statuses = ['All', 'Empty', 'Low', 'Partial', 'Full'];
  warehouses = signal<WarehouseDto[]>([]);
  catalogItems = signal<ItemMaster[]>([]);
  detailStockItems = signal<InventoryStockDto[]>([]);
  loadingDetailItems = signal(false);
  savingItem = signal(false);
  mockUsed = false;

  modalForm = {
    shelfCode: '',
    shelfName: '',
    warehouseId: '',
    aisle: '',
    section: '',
    level: '',
    capacity: 100,
    description: '',
    isActive: true,
  };

  addItemForm = {
    itemId: '',
    quantity: 1,
    batchNumber: '',
    remarks: '',
  };

  formErrors = signal<Record<string, string>>({});

  shelves = signal<Shelf[]>([]);

  statusDistribution = computed(() => {
    const s = this.shelves();
    const empty = s.filter(x => x.status === 'Empty').length;
    const low = s.filter(x => x.status === 'Low').length;
    const partial = s.filter(x => x.status === 'Partial').length;
    const full = s.filter(x => x.status === 'Full').length;
    const total = s.length || 1;
    return { empty, low, partial, full, total };
  });

  totalShelves = computed(() => this.shelves().length);
  totalItems = computed(() => this.shelves().reduce((sum, s) => sum + s.itemsCount, 0));
  totalCapacity = computed(() => this.shelves().reduce((sum, s) => sum + s.capacity, 0));
  avgOccupancy = computed(() => {
    const all = this.shelves();
    if (all.length === 0) return 0;
    const total = all.reduce((s, x) => s + (x.capacity > 0 ? (x.itemsCount / x.capacity) * 100 : 0), 0);
    return Math.round(total / all.length);
  });
  activeShelves = computed(() => this.shelves().filter(s => s.isActive).length);
  fullCount = computed(() => this.shelves().filter(s => s.status === 'Full').length);

  filteredShelves = computed(() => {
    const search = this.searchTerm().toLowerCase();
    const status = this.statusFilter();
    const whId = this.selectedWarehouseId();
    return this.shelves().filter(s => {
      const matchesSearch = !search ||
        s.shelfCode.toLowerCase().includes(search) ||
        s.shelfName.toLowerCase().includes(search) ||
        s.warehouseName.toLowerCase().includes(search);
      const matchesStatus = status === 'All' || s.status === status;
      const matchesWh = whId === 'all' || s.warehouseId === whId;
      return matchesSearch && matchesStatus && matchesWh;
    });
  });

  totalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredShelves().length / this.pageSize))
  );

  pagedShelves = computed(() => {
    const start = (this.page() - 1) * this.pageSize;
    return this.filteredShelves().slice(start, start + this.pageSize);
  });

  groupedByWarehouse = computed(() => {
    const shelves = this.shelves();
    const map = new Map<string, Shelf[]>();
    shelves.forEach(s => {
      const list = map.get(s.warehouseId) || [];
      list.push(s);
      map.set(s.warehouseId, list);
    });
    return Array.from(map.entries()).map(([whId, shelves]) => ({
      warehouseId: whId,
      warehouseName: shelves[0]?.warehouseName || whId,
      shelves,
    }));
  });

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

  private createMockShelves(): Shelf[] {
    const wh = [
      { id: 'wh-001', name: 'Main Warehouse' },
      { id: 'wh-002', name: 'Branch Warehouse A' },
      { id: 'wh-003', name: 'Cold Storage' },
    ];
    const ts = '2025-05-15T10:00:00.000Z';
    const shelves: Shelf[] = [];
    let idx = 0;

    wh.forEach(w => {
      const aisles = ['A', 'B'];
      aisles.forEach(aisle => {
        for (let rack = 1; rack <= 3; rack++) {
          for (let shelf = 1; shelf <= 2; shelf++) {
            idx++;
            const items = [0, 0, 5, 12, 25, 40, 55, 70, 85, 95, 100, 110, 0, 18, 30, 48, 62, 78, 90][idx % 19];
            const cap = [50, 75, 100, 100, 150][idx % 5];
            const pct = cap > 0 ? items / cap : 0;
            const status: Shelf['status'] = items === 0 ? 'Empty' : pct <= 0.3 ? 'Low' : pct < 1 ? 'Partial' : 'Full';
            shelves.push({
              id: `sh-${String(idx).padStart(3, '0')}`,
              shelfCode: `${aisle}-R${rack}-S${shelf}`,
              shelfName: `Aisle ${aisle}, Rack ${rack}, Shelf ${shelf}`,
              warehouseId: w.id,
              warehouseName: w.name,
              aisle,
              section: `R${rack}`,
              level: `S${shelf}`,
              capacity: cap,
              itemsCount: items,
              status,
              description: `${w.name} - ${aisle}${rack}/${shelf}`,
              isActive: idx % 7 !== 0,
              createdAt: ts,
            });
          }
        }
      });
    });

    return shelves;
  }

  loadData(): void {
    this.isLoading.set(true);
    this.loadError.set(null);

    this.warehousesService.getAll().subscribe({
      next: (response) => {
        if (response.success && response.data) {
          this.warehouses.set(response.data);
        }
      },
      error: () => {}
    });

    this.shelvesService.getAll({ pageSize: 200 }).subscribe({
      next: (response) => {
        if (response.success) {
          const list = Array.isArray(response.data) ? response.data : [];
          const shelves: Shelf[] = list.map((dto: ShelfLocationDto) => {
            const capacity = Number(dto.capacity) || 100;
            const itemsCount = Number(dto.totalQuantity ?? dto.currentUtilization ?? 0) || 0;
            return {
              id: dto.id,
              shelfCode: dto.shelfCode || dto.fullAddress || '',
              shelfName: dto.shelfName || dto.fullAddress || dto.shelfCode || '',
              warehouseId: dto.warehouseId,
              warehouseName: dto.warehouseName || '',
              aisle: dto.aisle || '',
              section: dto.rack || dto.section || '',
              level: dto.shelfNumber || dto.level || '',
              capacity,
              itemsCount,
              status: this.calcStatus(itemsCount, capacity),
              description: dto.description || '',
              isActive: dto.isActive,
              createdAt: dto.createdAt || new Date().toISOString(),
            };
          });
          this.mockUsed = false;
          this.shelves.set(shelves);
          this.page.set(1);
        } else {
          this.shelves.set([]);
          this.loadError.set(response.message || 'Failed to load shelves.');
        }
        this.isLoading.set(false);
      },
      error: (error: unknown) => {
        console.error('Error loading shelves:', error);
        let msg = 'Failed to reach the server.';
        if (error instanceof HttpErrorResponse) {
          msg = error.status === 0 ? 'Cannot reach the API (network).' : `HTTP ${error.status}.`;
        }
        this.shelves.set([]);
        this.loadError.set(msg);
        this.isLoading.set(false);
      },
    });
  }

  private useMockFallback(): void {
    if (this.mockUsed) return;
    this.mockUsed = true;
    const existing = this.shelves();
    const mock = this.createMockShelves();
    if (existing.length < 3) {
      this.shelves.set(mock);
      this.page.set(1);
      this.notification.set({ type: 'info', message: 'Showing sample data. Connect to the API for live data.' });
    }
  }

  private calcStatus(count: number, capacity: number): Shelf['status'] {
    if (count === 0) return 'Empty';
    const pct = count / capacity;
    if (pct <= 0.3) return 'Low';
    if (pct < 1) return 'Partial';
    return 'Full';
  }

  onWarehouseChange(value: string): void {
    this.selectedWarehouseId.set(value);
    this.page.set(1);
  }

  onSearchInput(value: string): void {
    this.searchTerm.set(value);
    this.page.set(1);
  }

  onStatusFilterChange(value: string): void {
    this.statusFilter.set(value);
    this.page.set(1);
  }

  clearFilters(): void {
    this.searchTerm.set('');
    this.statusFilter.set('All');
    this.selectedWarehouseId.set('all');
    this.page.set(1);
  }

  goToPage(p: number): void {
    if (p >= 1 && p <= this.totalPages()) {
      this.page.set(p);
    }
  }

  openAddModal(): void {
    this.selectedShelf.set(null);
    const defaultWh =
      this.selectedWarehouseId() !== 'all'
        ? this.selectedWarehouseId()
        : (this.warehouses()[0]?.id || '');
    this.modalForm = {
      shelfCode: '',
      shelfName: '',
      warehouseId: defaultWh,
      aisle: '',
      section: '',
      level: '',
      capacity: 100,
      description: '',
      isActive: true,
    };
    this.formErrors.set({});
    this.modalMode.set('add-edit');
    this.showModal.set(true);
  }

  openEditModal(shelf: Shelf): void {
    this.selectedShelf.set(shelf);
    this.modalForm = {
      shelfCode: shelf.shelfCode,
      shelfName: shelf.shelfName,
      warehouseId: shelf.warehouseId,
      aisle: shelf.aisle,
      section: shelf.section,
      level: shelf.level,
      capacity: shelf.capacity,
      description: shelf.description,
      isActive: shelf.isActive,
    };
    this.formErrors.set({});
    this.modalMode.set('add-edit');
    this.showModal.set(true);
  }

  openDetailModal(shelf: Shelf): void {
    this.selectedShelf.set(shelf);
    this.detailStockItems.set([]);
    this.loadingDetailItems.set(true);
    this.modalMode.set('detail');
    this.showModal.set(true);
    this.inventoryService.getStockByShelf(shelf.id).subscribe({
      next: (res) => {
        this.detailStockItems.set(Array.isArray(res.data) ? res.data : []);
        this.loadingDetailItems.set(false);
      },
      error: () => this.loadingDetailItems.set(false),
    });
  }

  openAddItemModal(shelf: Shelf): void {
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
          this.loadData();
        } else {
          this.notification.set({ type: 'error', message: res.message || 'Failed to add item to shelf.' });
        }
      },
      error: (err: HttpErrorResponse) => {
        this.savingItem.set(false);
        const msg = err.error?.message || 'Failed to add item to shelf.';
        this.notification.set({ type: 'error', message: msg });
      },
    });
  }

  openDeleteModal(shelf: Shelf): void {
    this.shelfToDelete.set(shelf);
    this.modalMode.set('delete');
    this.showModal.set(true);
  }

  closeModal(): void {
    this.showModal.set(false);
    this.modalMode.set(null);
    this.selectedShelf.set(null);
    this.shelfToDelete.set(null);
    this.detailStockItems.set([]);
    this.formErrors.set({});
  }

  validateForm(): boolean {
    const errors: Record<string, string> = {};
    if (!this.modalForm.shelfCode.trim()) errors['shelfCode'] = 'Shelf code is required';
    if (!this.modalForm.shelfName.trim()) errors['shelfName'] = 'Shelf name is required';
    if (!this.selectedShelf() && !this.modalForm.warehouseId) errors['warehouseId'] = 'Warehouse is required';
    if (this.modalForm.capacity < 1) errors['capacity'] = 'Capacity must be at least 1';
    this.formErrors.set(errors);
    return Object.keys(errors).length === 0;
  }

  saveShelf(): void {
    if (!this.validateForm()) return;
    const data = this.modalForm;
    const editing = this.selectedShelf();
    const warehouseId = data.warehouseId || this.warehouses()[0]?.id || '';
    const aisle = data.aisle.trim() || data.shelfCode.trim();
    const rack = data.section.trim() || 'R1';
    const shelfNumber = data.level.trim() || data.shelfCode.trim();

    if (editing) {
      this.shelvesService.update({
        id: editing.id,
        aisle,
        rack,
        shelfNumber,
        zone: data.shelfName.trim() || data.description.trim() || undefined,
        binType: data.shelfCode.trim(),
        capacity: Number(data.capacity) || 100,
        isActive: data.isActive,
      }).subscribe({
        next: (res) => {
          if (res.success) {
            this.signalRService.notifyLocalChange('ShelfLocation', 'updated', editing.id);
            this.notification.set({ type: 'success', message: `Shelf "${data.shelfCode}" updated.` });
            this.closeModal();
            this.loadData();
          } else {
            this.notification.set({ type: 'error', message: res.message || 'Failed to update shelf.' });
          }
        },
        error: (err: HttpErrorResponse) => {
          this.notification.set({ type: 'error', message: err.error?.message || 'Error updating shelf.' });
        }
      });
    } else {
      if (!warehouseId) {
        this.notification.set({ type: 'error', message: 'Please create or select a warehouse first.' });
        return;
      }
      this.shelvesService.create({
        warehouseId,
        aisle,
        rack,
        shelfNumber,
        zone: data.shelfName.trim() || data.description.trim() || undefined,
        binType: data.shelfCode.trim(),
        capacity: Number(data.capacity) || 100,
      }).subscribe({
        next: (res) => {
          if (res.success) {
            this.signalRService.notifyLocalChange('ShelfLocation', 'created', String(res.data ?? ''));
            this.notification.set({ type: 'success', message: `Shelf "${data.shelfCode}" created.` });
            this.closeModal();
            this.loadData();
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
          this.notification.set({ type: 'success', message: `Shelf "${shelf.shelfCode}" deleted.` });
          this.closeModal();
          this.loadData();
        } else {
          this.notification.set({ type: 'error', message: res.message || 'Failed to delete shelf.' });
          this.closeModal();
        }
      },
      error: (err: HttpErrorResponse) => {
        this.notification.set({ type: 'error', message: err.error?.message || `Failed to delete "${shelf.shelfCode}".` });
        this.closeModal();
      }
    });
  }

  exportCSV(): void {
    const items = this.filteredShelves();
    const header = 'Code,Name,Warehouse,Aisle,Section,Level,Capacity,Items,Occupancy %,Status,Active,Created';
    const rows = items.map(s =>
      `"${s.shelfCode}","${s.shelfName}","${s.warehouseName}","${s.aisle}","${s.section}","${s.level}",${s.capacity},${s.itemsCount},${s.capacity > 0 ? Math.round(s.itemsCount / s.capacity * 100) : 0},"${s.status}",${s.isActive},"${s.createdAt}"`
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shelves_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.notification.set({ type: 'success', message: `Exported ${items.length} shelves to CSV.` });
  }

  getOccupancyPct(shelf: Shelf): number {
    return shelf.capacity > 0 ? Math.round((shelf.itemsCount / shelf.capacity) * 100) : 0;
  }

  getOccupancyColor(pct: number): string {
    if (pct === 0) return '#6b7280';
    if (pct <= 30) return '#10b981';
    if (pct <= 70) return '#f59e0b';
    if (pct < 100) return '#f97316';
    return '#ef4444';
  }

  getStatusIcon(status: string): string {
    const icons: Record<string, string> = {
      Empty: 'bi-box-seam',
      Low: 'bi-arrow-up-circle',
      Partial: 'bi-exclamation-triangle',
      Full: 'bi-x-octagon',
    };
    return icons[status] || 'bi-question-circle';
  }

  getStatusBadgeClass(status: string): string {
    const classes: Record<string, string> = {
      Empty: 'badge-gray',
      Low: 'badge-green',
      Partial: 'badge-yellow',
      Full: 'badge-red',
    };
    return classes[status] || 'badge-gray';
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

  isMockBadge(): boolean {
    return this.mockUsed;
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

  statusPct(key: 'empty' | 'low' | 'partial' | 'full'): number {
    const d = this.statusDistribution();
    const map: Record<string, number> = { empty: d.empty, low: d.low, partial: d.partial, full: d.full };
    return Math.round((map[key] / d.total) * 100);
  }

  hasActiveFilters(): boolean {
    return this.searchTerm() !== '' || this.statusFilter() !== 'All' || this.selectedWarehouseId() !== 'all';
  }

  itemsPct = computed(() => {
    const cap = this.totalCapacity();
    return cap > 0 ? Math.round((this.totalItems() / cap) * 100) : 0;
  });

  activePct = computed(() => {
    const t = this.totalShelves();
    return t > 0 ? Math.round((this.activeShelves() / t) * 100) : 0;
  });

  donutData = computed(() => {
    const d = this.statusDistribution();
    const entries = [
      { label: 'Empty', value: d.empty, color: '#6b7280' },
      { label: 'Low', value: d.low, color: '#10b981' },
      { label: 'Partial', value: d.partial, color: '#f59e0b' },
      { label: 'Full', value: d.full, color: '#ef4444' },
    ];
    const circumference = 2 * Math.PI * 50;
    let cum = 0;
    return entries.map(e => {
      const pct = e.value / d.total;
      const offset = cum;
      cum += pct * circumference;
      return { ...e, pct: Math.round(pct * 100), offset, circumference };
    });
  });

  whOccupancy = computed(() => {
    const groups = this.groupedByWarehouse();
    return groups.map(g => {
      const totalCap = g.shelves.reduce((s, sh) => s + sh.capacity, 0);
      const totalItems = g.shelves.reduce((s, sh) => s + sh.itemsCount, 0);
      const pct = totalCap > 0 ? Math.round((totalItems / totalCap) * 100) : 0;
      return { name: g.warehouseName, items: totalItems, capacity: totalCap, pct };
    });
  });

  readonly circumference = 2 * Math.PI * 50;

  getDonutOffset(index: number): number {
    return this.donutData()[index]?.offset ?? 0;
  }

  selectedWarehouseName(): string {
    const id = this.selectedWarehouseId();
    if (id === 'all') return 'All Warehouses';
    return this.warehouses().find(w => w.id === id)?.warehouseName || 'Unknown';
  }
}
