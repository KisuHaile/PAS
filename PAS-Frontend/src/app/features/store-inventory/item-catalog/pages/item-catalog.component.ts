import { Component, signal, computed, inject, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { timeout, catchError } from 'rxjs/operators';
import { forkJoin, of } from 'rxjs';
import { CategoriesService } from '../../../../core/services/categories.service';
import { PropertyTypesService } from '../../../../core/services/property-types.service';
import { PropertyCategoriesService } from '../../../../core/services/property-categories.service';
import { ItemMasterService, ItemMasterPaginatedResponse, ItemClassificationDto } from '../../../../core/services/item-master.service';
import { InventoryService } from '../../../../core/services/inventory.service';
import { WarehousesService, WarehouseDto } from '../../../../core/services/warehouses.service';
import { ShelvesService, ShelfLocationDto } from '../../../../core/services/shelves.service';
import { QrCodeService, DecodedQrPayload } from '../../../../core/services/qr-code.service';
import { SignalRService } from '../../../../core/services/signalr.service';
import { QrScannerModalComponent } from '../../../../shared/components/qr-scanner-modal/qr-scanner-modal.component';

import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, PieChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
  BarChart, PieChart,
  TooltipComponent, GridComponent, LegendComponent,
  CanvasRenderer,
]);

interface Item {
  id?: string;
  sku: string;
  name: string;
  category: string;
  categoryId?: string;
  propertyTypeId?: string;
  propertyTypeName?: string;
  propertyCategoryId?: string;
  propertyCategoryName?: string;
  uom: string;
  minStock: number;
  currentStock: number;
  status: 'Active' | 'Low Stock' | 'Out of Stock';
  price: number;
  qrCode?: string;
}

interface StockLocation {
  warehouse: string;
  shelfLocation: string;
  quantity: number;
  reserved: number;
  available: number;
}

interface Movement {
  date: string;
  type: string;
  quantity: number;
  reference: string;
  user: string;
  balance: number;
}

interface Toast {
  message: string;
  type: 'success' | 'error' | 'info';
  visible: boolean;
}

@Component({
  selector: 'app-item-catalog',
  standalone: true,
  imports: [CommonModule, FormsModule, NgxEchartsDirective, QrScannerModalComponent],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './item-catalog.component.html',
  styleUrls: ['./item-catalog.component.scss']
})
export class ItemCatalogComponent {
  searchTerm = signal('');
  categoryFilter = signal('All Categories');
  statusFilter = signal('All Status');
  sortBy = signal('Name');
  sortDirection = signal<'asc' | 'desc'>('asc');
  viewMode = signal('table');
  detailTab = signal<'info' | 'stock' | 'movements'>('info');

  categories = ['All Categories', 'Electronics', 'Furniture', 'Stationery', 'Supplies', 'IT Equipment', 'Accessories', 'Networking'];
  statuses = ['All Status', 'Active', 'Low Stock', 'Out of Stock'];
  sortOptions = ['Name', 'SKU', 'Category', 'Stock', 'Price'];

  toast = signal<Toast>({ message: '', type: 'info', visible: false });
  private toastTimer: any = null;
  isLoading = signal(false);
  items = signal<Item[]>([]);

  showItemModal = signal(false);
  showAddForm = signal(false);
  showBulkImportModal = signal(false);
  selectedItem = signal<Item | null>(null);

  selectedIds = signal<string[]>([]);
  isEditing = signal(false);
  showAdjustModal = signal(false);
  adjustDraft = signal<{ itemId?: string; adjustmentType?: 'increase'|'decrease'|'set'; quantity?: number; reason?: string }>({ itemId: undefined, adjustmentType: 'increase', quantity: 0, reason: '' });
  adjustModeBulk = signal(false);

  totalItems = computed(() => this.items().length);
  activeItems = computed(() => this.items().filter(i => i.status === 'Active').length);
  lowStockItems = computed(() => this.items().filter(i => i.status === 'Low Stock').length);
  outOfStockItems = computed(() => this.items().filter(i => i.status === 'Out of Stock').length);
  categoryCount = computed(() => new Set(this.items().map(i => i.category)).size);
  totalStockValue = computed(() => this.items().reduce((sum, i) => sum + i.currentStock * i.price, 0));

  activePercentage = computed(() => this.totalItems() ? Math.round(this.activeItems() / this.totalItems() * 100) : 0);
  lowStockPercentage = computed(() => this.totalItems() ? Math.round(this.lowStockItems() / this.totalItems() * 100) : 0);
  outOfStockPercentage = computed(() => this.totalItems() ? Math.round(this.outOfStockItems() / this.totalItems() * 100) : 0);

  categoryBreakdown = computed(() => {
    const map = new Map<string, number>();
    this.items().forEach(i => map.set(i.category, (map.get(i.category) || 0) + 1));
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  });

  activeFilters = computed(() => {
    const filters: string[] = [];
    if (this.categoryFilter() !== 'All Categories') filters.push(`Category: ${this.categoryFilter()}`);
    if (this.statusFilter() !== 'All Status') filters.push(`Status: ${this.statusFilter()}`);
    return filters;
  });

  hasActiveFilters = computed(() => this.activeFilters().length > 0 || this.searchTerm().length > 0);

  filteredItems = computed(() => {
    const search = this.searchTerm().toLowerCase();
    const category = this.categoryFilter();
    const status = this.statusFilter();
    const sort = this.sortBy();
    const dir = this.sortDirection();

    let items = this.items().filter(item => {
      const matchesSearch = item.name.toLowerCase().includes(search) ||
                            item.sku.toLowerCase().includes(search) ||
                            item.category.toLowerCase().includes(search);
      const matchesCategory = category === 'All Categories' || item.category === category;
      const matchesStatus = status === 'All Status' || item.status === status;
      return matchesSearch && matchesCategory && matchesStatus;
    });

    const cmp = (a: any, b: any) => {
      if (a < b) return dir === 'asc' ? -1 : 1;
      if (a > b) return dir === 'asc' ? 1 : -1;
      return 0;
    };

    switch(sort) {
      case 'Name': items.sort((a, b) => cmp(a.name.toLowerCase(), b.name.toLowerCase())); break;
      case 'SKU': items.sort((a, b) => cmp(a.sku.toLowerCase(), b.sku.toLowerCase())); break;
      case 'Category': items.sort((a, b) => cmp(a.category.toLowerCase(), b.category.toLowerCase())); break;
      case 'Stock': items.sort((a, b) => cmp(a.currentStock, b.currentStock)); break;
      case 'Price': items.sort((a, b) => cmp(a.price, b.price)); break;
    }

    return items;
  });

    stockLocations = signal<StockLocation[]>([]);
  recentMovements = signal<Movement[]>([]);

  newItem = signal<Partial<Item & { isActive?: boolean; warehouseId?: string; shelfId?: string; subCategoryId?: string; qrCode?: string; propertyTypeId?: string; propertyCategoryId?: string }>>({
    sku: '',
    name: '',
    category: '',
    subCategoryId: '',
    propertyTypeId: '',
    propertyCategoryId: '',
    uom: 'PCS',
    minStock: 0,
    currentStock: 0,
    price: 0,
    isActive: true,
    warehouseId: '',
    shelfId: '',
    qrCode: '',
  });

  private readonly itemService = inject(ItemMasterService);
  private readonly inventoryService = inject(InventoryService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly propertyTypesService = inject(PropertyTypesService);
  private readonly propertyCategoriesService = inject(PropertyCategoriesService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly shelvesService = inject(ShelvesService);
  private readonly qrCodeService = inject(QrCodeService);
  private readonly signalRService = inject(SignalRService);

  propertyTypesList = signal<{ id: string; name: string }[]>([]);
  propertyCategoriesList = signal<{ id: string; name: string }[]>([]);
  categoriesList = signal<{ id: string; name: string }[]>([]);
  subCategoriesList = signal<{ id: string; name: string }[]>([]);
  private readonly categoryHierarchy = signal<any[]>([]);
  warehousesList = signal<WarehouseDto[]>([]);
  shelvesList = signal<ShelfLocationDto[]>([]);

  showQrScanner = signal(false);
  qrScanTarget = signal<'form' | 'lookup'>('lookup');
  qrPreviewUrl = signal<string | null>(null);
  qrModalInfo = signal<{ title: string; subtitle: string; payload: string; dataUrl: string; decoded: DecodedQrPayload } | null>(null);
  detailQrDataUrl = signal<string | null>(null);
  detailQrPayload = signal<string>('');
  detailQrDecoded = signal<DecodedQrPayload | null>(null);
  filteredShelves = computed(() => {
    const whId = this.newItem().warehouseId;
    if (!whId) return [];
    return this.shelvesList().filter(
      (s) => String(s.warehouseId) === String(whId) && s.isActive !== false
    );
  });
  bulkEditDraft = signal<{ category?: string; uom?: string; minStock?: number }>({ category: undefined, uom: undefined, minStock: undefined });
  bulkAdjustDraft = signal<{ adjustmentType?: 'increase'|'decrease'|'set'; quantity?: number; reason?: string }>({ adjustmentType: 'increase', quantity: 0, reason: '' });

  get stockByCategoryOpts(): Record<string, unknown> {
    const data = this.categoryBreakdown();
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: '{b}<br/><strong>{c}</strong> items'
      },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '10%', containLabel: true },
      xAxis: { type: 'category', data: data.map(c => c.name), axisLabel: { color: '#94a3b8', rotate: 15, fontSize: 10 }, axisLine: { show: false }, axisTick: { show: false } },
      yAxis: { type: 'value', axisLabel: { color: '#94a3b8', fontSize: 10 }, splitLine: { lineStyle: { color: 'rgba(148,163,184,0.1)' } } },
      series: [{
        type: 'bar',
        data: data.map((c, i) => ({
          value: c.count,
          itemStyle: { color: colors[i % colors.length], borderRadius: [6, 6, 0, 0] }
        })),
        barWidth: '55%',
        animationDuration: 800,
        animationEasing: 'elasticOut'
      }]
    };
  }

  get statusPieOpts(): Record<string, unknown> {
    const total = this.totalItems() || 1;
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} items ({d}%)' },
      graphic: [{
        type: 'text',
        left: 'center',
        top: 'center',
        style: {
          text: `${total}`,
          fill: 'var(--text-color)',
          fontSize: 24,
          fontWeight: 800,
          fontFamily: 'Inter, sans-serif'
        }
      }],
      series: [{
        type: 'pie',
        radius: ['55%', '75%'],
        center: ['50%', '50%'],
        avoidLabelOverlap: false,
        label: { show: true, position: 'outside', formatter: '{b}\n{d}%', color: '#94a3b8', fontSize: 11, lineHeight: 16, fontWeight: 600 },
        labelLine: { length: 8, length2: 12, smooth: true },
        emphasis: { itemStyle: { shadowBlur: 15, shadowOffsetX: 0, shadowColor: 'rgba(0,0,0,0.2)' }, scale: true, scaleSize: 8 },
        animationDuration: 1000,
        animationEasing: 'cubicOut',
        data: [
          { value: this.activeItems(), name: 'Active', itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#10b981' }, { offset: 1, color: '#059669' }]) as any } },
          { value: this.lowStockItems(), name: 'Low Stock', itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#f59e0b' }, { offset: 1, color: '#d97706' }]) as any } },
          { value: this.outOfStockItems(), name: 'Out of Stock', itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#ef4444' }, { offset: 1, color: '#dc2626' }]) as any } },
        ]
      }]
    };
  }

  constructor() {
    this.loadCategories();
    this.loadPropertyClassifications();
    this.loadWarehouses();
    this.loadShelves();
    this.loadItems();
  }

  loadPropertyClassifications(): void {
    forkJoin({
      typesRes: this.propertyTypesService.getAll().pipe(catchError(() => of({ data: [] }))),
      propCatsRes: this.propertyCategoriesService.getAll().pipe(catchError(() => of({ data: [] }))),
    }).subscribe({
      next: ({ typesRes, propCatsRes }: any) => {
        const typeRows = Array.isArray(typesRes?.data) ? typesRes.data : (typesRes?.data?.items ?? []);
        this.propertyTypesList.set(
          (typeRows || []).map((t: any) => ({
            id: String(t.id),
            name: String(t.name || t.typeName || ''),
          })),
        );
        const catRows = Array.isArray(propCatsRes?.data) ? propCatsRes.data : (propCatsRes?.data?.items ?? []);
        this.propertyCategoriesList.set(
          (catRows || []).map((c: any) => ({
            id: String(c.id),
            name: String(c.name || ''),
          })),
        );
      },
    });
  }

  loadWarehouses(): void {
    this.warehousesService.getAll({ isActive: true }).subscribe({
      next: (res) => {
        if (res?.success !== false && Array.isArray(res?.data)) {
          this.warehousesList.set(res.data.filter((w) => w.isActive !== false));
        }
      },
    });
  }

  loadShelves(): void {
    this.shelvesService.getAll({ isActive: true, pageSize: 500 }).subscribe({
      next: (res) => {
        if (res?.success !== false && Array.isArray(res?.data)) {
          this.shelvesList.set(res.data);
        }
      },
    });
  }

  loadCategories(): void {
    this.categoriesService.getAll(1, 200).subscribe({
      next: (res: any) => {
        const data = Array.isArray(res.data) ? res.data : (res.data?.items || []);
        if (data?.length) {
          this.categoriesList.set(data.map((c: any) => ({
            id: String(c.id),
            name: c.name || c.categoryName
          })));
        }
      }
    });
    this.categoriesService.getHierarchy().pipe(catchError(() => of(null))).subscribe({
      next: (res: any) => {
        const tree = Array.isArray(res?.data) ? res.data : [];
        this.categoryHierarchy.set(tree);
      }
    });
  }

  private loadSubCategoriesFor(categoryId: string, selectedSubId: string = ''): void {
    if (!categoryId) {
      this.subCategoriesList.set([]);
      return;
    }
    this.categoriesService.getSubCategories(categoryId).pipe(catchError(() => of(null))).subscribe({
      next: (res: any) => {
        const raw = Array.isArray(res?.data) ? res.data : (res?.data?.items || []);
        const mapped = (raw || [])
          .filter((s: any) => s.isActive !== false)
          .map((s: any) => ({ id: String(s.id), name: String(s.name || s.categoryName || '') }));
        this.subCategoriesList.set(mapped);
        if (selectedSubId && mapped.some((s: any) => s.id === selectedSubId)) {
          this.newItem.update((n) => ({ ...(n as any), subCategoryId: selectedSubId }));
        }
      }
    });
  }

  loadItems(page = 1, pageSize = 50): void {
    forkJoin({
      itemsRes: this.itemService.getItemMasters(page, pageSize),
      classRes: this.itemService.getClassifications().pipe(catchError(() => of({ success: true, data: [] as ItemClassificationDto[] }))),
    }).subscribe({
      next: ({ itemsRes: res, classRes }) => {
        if (res?.success && res.data) {
          const classMap = new Map<string, ItemClassificationDto>();
          for (const c of classRes?.data ?? []) {
            if (c.itemId) classMap.set(String(c.itemId).toLowerCase(), c);
          }
          const paginated = res.data as ItemMasterPaginatedResponse;
          const dt = paginated.items || [];
          const mapped = dt.map(i => {
            const curStock = Number(i.currentStock ?? (i as any).stockQuantity ?? 0);
            const minStk = Number(i.minStockLevel ?? 0);
            const cls = classMap.get(String(i.id).toLowerCase());
            return {
              id: String(i.id),
              sku: i.sku,
              name: i.itemName,
              category: i.categoryName || 'Uncategorized',
              categoryId: (i as any).categoryId ? String((i as any).categoryId) : undefined,
              propertyTypeId: cls?.propertyTypeId ? String(cls.propertyTypeId) : undefined,
              propertyTypeName: cls?.propertyTypeName || undefined,
              propertyCategoryId: cls?.propertyCategoryId ? String(cls.propertyCategoryId) : undefined,
              propertyCategoryName: cls?.propertyCategoryName || undefined,
              uom: i.unitOfMeasure || 'PCS',
              minStock: minStk,
              currentStock: curStock,
              status: this.computeStatus(curStock, minStk),
              price: Number((i as any).unitPrice ?? (i as any).price ?? 0),
              qrCode: (i as any).qrCode || undefined
            } as unknown as Item;
          });
          this.items.set(mapped);
        }
      },
    });
  }

  showToast(message: string, type: 'success' | 'error' | 'info' = 'success'): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast.set({ message, type, visible: true });
    this.toastTimer = setTimeout(() => {
      this.toast.set({ message: '', type: 'info', visible: false });
    }, 3000);
  }

  clearSearch(): void {
    this.searchTerm.set('');
  }

  clearAllFilters(): void {
    this.searchTerm.set('');
    this.categoryFilter.set('All Categories');
    this.statusFilter.set('All Status');
  }

  removeFilter(filter: string): void {
    if (filter.startsWith('Category:')) this.categoryFilter.set('All Categories');
    if (filter.startsWith('Status:')) this.statusFilter.set('All Status');
  }

  toggleSort(field: string): void {
    if (this.sortBy() === field) {
      this.sortDirection.update(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortBy.set(field);
      this.sortDirection.set('asc');
    }
  }

  getSortIcon(field: string): string {
    if (this.sortBy() !== field) return 'bi-arrow-down-up';
    return this.sortDirection() === 'asc' ? 'bi-sort-up' : 'bi-sort-down';
  }

  toggleSelect(idOrSku: string): void {
    const sel = new Set(this.selectedIds());
    if (sel.has(idOrSku)) sel.delete(idOrSku); else sel.add(idOrSku);
    this.selectedIds.set(Array.from(sel));
  }

  selectAll(): void {
    const ids = this.filteredItems().map(i => i.id ?? i.sku);
    this.selectedIds.set(ids);
  }

  selectLowStock(): void {
    const ids = this.filteredItems().filter(i => i.status === 'Low Stock').map(i => i.id ?? i.sku);
    this.selectedIds.set(ids);
  }

  selectOutOfStock(): void {
    const ids = this.filteredItems().filter(i => i.status === 'Out of Stock').map(i => i.id ?? i.sku);
    this.selectedIds.set(ids);
  }

  clearSelection(): void {
    this.selectedIds.set([]);
  }

  bulkEdit(): void {
    this.bulkEditDraft.set({ category: undefined, uom: undefined, minStock: undefined });
    this.showBulkImportModal.set(true);
  }

  performBulkEdit(): void {
    const draft = this.bulkEditDraft();
    const selected = this.filteredItems().filter(i => this.selectedIds().includes(i.id ?? i.sku));
    if (!selected.length) return;
    let remaining = selected.length;
    selected.forEach(item => {
      if (!item.id) { remaining -= 1; if (remaining === 0) this.loadItems(); return; }
      const payload: any = {};
      if (draft.category !== undefined) payload.categoryName = draft.category;
      if (draft.uom !== undefined) payload.unitOfMeasure = draft.uom;
      if (draft.minStock !== undefined) payload.minStockLevel = draft.minStock;
      if (Object.keys(payload).length === 0) { remaining -= 1; if (remaining === 0) this.loadItems(); return; }
      this.itemService.updateItemMaster(item.id, payload).subscribe({
        next: () => { remaining -= 1; if (remaining === 0) { this.showBulkImportModal.set(false); this.selectedIds.set([]); this.loadItems(); this.showToast(`${selected.length} items updated`); } },
        error: () => { remaining -= 1; if (remaining === 0) { this.showBulkImportModal.set(false); this.selectedIds.set([]); this.loadItems(); } }
      });
    });
  }

  bulkAdjustStock(): void {
    this.bulkAdjustDraft.set({ adjustmentType: 'increase', quantity: 0, reason: '' });
    this.adjustDraft.set({ itemId: undefined, adjustmentType: this.bulkAdjustDraft().adjustmentType, quantity: this.bulkAdjustDraft().quantity, reason: this.bulkAdjustDraft().reason });
    this.adjustModeBulk.set(true);
    this.showAdjustModal.set(true);
  }

  performBulkAdjust(): void {
    const draft = this.bulkAdjustDraft();
    const selected = this.filteredItems().filter(i => this.selectedIds().includes(i.id ?? i.sku));
    if (!selected.length || !draft.adjustmentType || !draft.quantity) return;
    let remaining = selected.length;
    selected.forEach(item => {
      if (!item.id) { remaining -= 1; if (remaining === 0) this.loadItems(); return; }
      const req = { itemId: item.id!, shelfId: '', adjustmentType: draft.adjustmentType!, quantity: draft.quantity!, reason: draft.reason ?? '' };
      this.inventoryService.adjustStock(req).subscribe({
        next: () => { remaining -= 1; if (remaining === 0) { this.showAdjustModal.set(false); this.selectedIds.set([]); this.loadItems(); this.showToast('Stock adjusted'); } },
        error: () => { remaining -= 1; if (remaining === 0) { this.showAdjustModal.set(false); this.selectedIds.set([]); this.loadItems(); } }
      });
    });
  }

  setBulkEditField(field: string, value: any): void {
    const numFields = ['minStock'];
    const v = numFields.includes(field) ? Number(value) : value;
    this.bulkEditDraft.update(d => ({ ...(d as any), [field]: v }));
  }

  setBulkAdjustField(field: string, value: any): void {
    const numFields = ['quantity'];
    const v = numFields.includes(field) ? Number(value) : value;
    this.bulkAdjustDraft.update(d => ({ ...(d as any), [field]: v }));
  }

  onSearchChange(value: string): void { this.searchTerm.set(value); }
  onCategoryChange(value: string): void { this.categoryFilter.set(value); }
  onStatusChange(value: string): void { this.statusFilter.set(value); }
  onSortChange(value: string): void { this.sortBy.set(value); }

  toggleViewMode(mode: 'card' | 'table'): void { this.viewMode.set(mode); }

  openItemModal(item: Item): void {
    this.selectedItem.set(item);
    this.detailTab.set('info');
    this.stockLocations.set([]);
    this.recentMovements.set([]);
    this.showItemModal.set(true);

    const qrPayload = item.qrCode?.trim() || `PAS-ITEM:${item.sku}:${item.id || item.sku}`;
    this.detailQrPayload.set(qrPayload);
    this.detailQrDecoded.set(this.qrCodeService.decodePayload(qrPayload));
    this.detailQrDataUrl.set(null);
    void this.qrCodeService.toDataUrl(qrPayload, 160).then((url) => this.detailQrDataUrl.set(url));

    if (item.id) {
      this.itemService.getItemMaster(item.id).subscribe({
        next: (res: any) => {
          const detail = res?.data;
          if (detail) {
         
            if (Array.isArray(detail.stockLocations)) {
              this.stockLocations.set(detail.stockLocations.map((s: any) => ({
                warehouse: s.warehouseName || 'Warehouse',
                shelfLocation: s.shelfLocation || 'Default Shelf',
                quantity: s.currentQuantity ?? 0,
                reserved: s.reservedQuantity ?? 0,
                available: s.availableQuantity ?? (s.currentQuantity ?? 0)
              })));
            }

         
            if (Array.isArray(detail.recentMovements)) {
              this.recentMovements.set(detail.recentMovements.map((m: any) => ({
                date: m.date ? new Date(m.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'N/A',
                type: m.transactionType || 'Adjustment',
                quantity: m.quantityChange ?? 0,
                reference: m.reference || m.shelfLocation || 'N/A',
                user: 'System',
                balance: m.quantityChange ?? 0
              })));
            }
          }
        }
      });
    }
  }

  closeItemModal(): void {
    this.showItemModal.set(false);
    this.selectedItem.set(null);
  }

  openAddForm(): void {
    this.isEditing.set(false);
    this.subCategoriesList.set([]);
    this.qrPreviewUrl.set(null);
    this.newItem.set({
      sku: '',
      name: '',
      category: '',
      subCategoryId: '',
      propertyTypeId: '',
      propertyCategoryId: '',
      uom: 'PCS',
      minStock: 0,
      currentStock: 0,
      price: 0,
      isActive: true,
      warehouseId: '',
      shelfId: '',
      qrCode: '',
    });
    this.showAddForm.set(true);
  }

  cancelAddForm(): void {
    this.showAddForm.set(false);
    this.isEditing.set(false);
    this.subCategoriesList.set([]);
    this.qrPreviewUrl.set(null);
  }

  openBulkImportModal(): void { this.showBulkImportModal.set(true); }
  closeBulkImportModal(): void { this.showBulkImportModal.set(false); }

  editItem(item: Item): void {
    this.isEditing.set(true);
    let parentId = '';
    let subId = '';

    const directParent = this.categoriesList().find(c => c.id === item.categoryId || c.name === item.category);
    if (directParent) {
      parentId = directParent.id;
    } else {
      const findParent = (nodes: any[], topId = ''): boolean => {
        for (const n of nodes || []) {
          const nid = String(n.id);
          const nname = String(n.name || n.categoryName || '');
          const rootId = topId || nid;
          if ((item.categoryId && nid === item.categoryId) || nname === item.category) {
            parentId = rootId;
            if (topId) subId = nid;
            return true;
          }
          if (Array.isArray(n.subCategories) && findParent(n.subCategories, rootId)) {
            return true;
          }
        }
        return false;
      };
      findParent(this.categoryHierarchy());
    }

    if (!parentId) {
      parentId = this.categoriesList()[0]?.id || '';
    }

    const qr = item.qrCode || '';
    this.newItem.set({
      sku: item.sku,
      name: item.name,
      category: parentId,
      subCategoryId: subId,
      propertyTypeId: item.propertyTypeId || '',
      propertyCategoryId: item.propertyCategoryId || '',
      uom: item.uom,
      minStock: item.minStock,
      currentStock: item.currentStock,
      price: item.price,
      isActive: item.status !== 'Out of Stock',
      qrCode: qr,
    });
    this.loadSubCategoriesFor(parentId, subId);
    void this.refreshQrPreview(qr);
    this.selectedItem.set(item);
    this.showAddForm.set(true);
  }

  private computeStatus(stock: number, minStock: number): Item['status'] {
    if (stock <= 0) return 'Out of Stock';
    if (stock <= minStock) return 'Low Stock';
    return 'Active';
  }

  private addToLocal(draft: Partial<Item & { isActive?: boolean }>): void {
    const nextId = String(Math.max(0, ...this.items().map(i => Number(i.id || 0))) + 1);
    const item: Item = {
      id: nextId,
      sku: draft.sku || '',
      name: draft.name || '',
      category: draft.category || 'Uncategorized',
      uom: draft.uom || 'PCS',
      minStock: draft.minStock ?? 0,
      currentStock: draft.currentStock ?? 0,
      price: draft.price ?? 0,
      status: this.computeStatus(draft.currentStock ?? 0, draft.minStock ?? 0),
    };
    this.items.update(list => [...list, item]);
  }

  private updateLocal(id: string, draft: Partial<Item & { isActive?: boolean }>): void {
    this.items.update(list =>
      list.map(i =>
        i.id === id
          ? { ...i, sku: draft.sku ?? i.sku, name: draft.name ?? i.name, category: draft.category ?? i.category, uom: draft.uom ?? i.uom, minStock: draft.minStock ?? i.minStock, currentStock: draft.currentStock ?? i.currentStock, price: draft.price ?? i.price, status: this.computeStatus(draft.currentStock ?? i.currentStock, draft.minStock ?? i.minStock) }
          : i
      )
    );
  }

  createItem(): void {
    const draft = this.newItem();
    if (!draft || !draft.sku || !draft.name) {
      this.showToast('SKU and Item Name are required.', 'error');
      return;
    }
    if (!draft.propertyTypeId) {
      this.showToast('Property Type is required.', 'error');
      return;
    }

    const initialStock = Number(draft.currentStock ?? 0);
    if (initialStock > 0 && (!draft.warehouseId || !draft.shelfId)) {
      this.showToast('Please select a Warehouse and Shelf Location for the initial stock.', 'error');
      return;
    }

    const selectedCat = this.categoriesList().find(c => c.id === draft.category || c.name === draft.category)
      || this.categoriesList()[0];
    const selectedSubCat = draft.subCategoryId
      ? this.subCategoriesList().find(s => s.id === draft.subCategoryId)
      : undefined;
    const effectiveCat = selectedSubCat || selectedCat;
    const ptObj = this.propertyTypesList().find(t => t.id === draft.propertyTypeId);
    const pcObj = draft.propertyCategoryId ? this.propertyCategoriesList().find(c => c.id === draft.propertyCategoryId) : undefined;
    const finalQrCode = draft.qrCode?.trim() || `PAS-ITEM:${draft.sku.trim()}:${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    this.isLoading.set(true);

    const payload: any = {
      sku: draft.sku.trim(),
      itemName: draft.name.trim(),
      categoryId: effectiveCat?.id,
      categoryName: effectiveCat?.name || draft.category,
      unitOfMeasure: draft.uom || 'PCS',
      minStockLevel: draft.minStock ?? 0,
      initialStock,
      currentStock: initialStock,
      warehouseId: draft.warehouseId || undefined,
      shelfId: draft.shelfId || undefined,
      unitPrice: draft.price ?? 0,
      qrCode: finalQrCode,
      status: (draft.isActive ?? true) ? 'Active' : 'Inactive'
    };

    this.itemService.createItemMaster(payload).subscribe({
      next: (res: any) => {
        if (res?.success) {
          const createdId = String(res.data || '');
          const finishCreate = () => {
            this.isLoading.set(false);
            this.signalRService.notifyLocalChange('ItemMaster', 'created', createdId);
            this.cancelAddForm();
            this.newItem.set({
              sku: '',
              name: '',
              category: '',
              subCategoryId: '',
              propertyTypeId: '',
              propertyCategoryId: '',
              uom: 'PCS',
              minStock: 0,
              currentStock: 0,
              price: 0,
              isActive: true,
              warehouseId: '',
              shelfId: '',
              qrCode: '',
            });
            this.showToast('Item created and saved successfully');
            this.loadItems();
          };
          if (createdId) {
            this.itemService.setClassification(createdId, {
              propertyTypeId: draft.propertyTypeId || null,
              propertyTypeName: ptObj?.name || '',
              propertyCategoryId: draft.propertyCategoryId || null,
              propertyCategoryName: pcObj?.name || '',
            }).subscribe({ next: finishCreate, error: finishCreate });
          } else {
            finishCreate();
          }
        } else {
          this.isLoading.set(false);
          this.showToast(res?.message || 'Failed to save item to database.', 'error');
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        const errorMsg = err?.error?.errors?.[0] || err?.error?.message || 'Database error: Failed to save item.';
        this.showToast(errorMsg, 'error');
      }
    });
  }

  updateItem(): void {
    const draft = this.newItem();
    const id = this.selectedItem()?.id;
    if (!id || !draft || !draft.sku || !draft.name) {
      this.showToast('SKU and Item Name are required.', 'error');
      return;
    }
    if (!draft.propertyTypeId) {
      this.showToast('Property Type is required.', 'error');
      return;
    }

    const selectedCat = this.categoriesList().find(c => c.id === draft.category || c.name === draft.category)
      || this.categoriesList()[0];
    const selectedSubCat = draft.subCategoryId
      ? this.subCategoriesList().find(s => s.id === draft.subCategoryId)
      : undefined;
    const effectiveCat = selectedSubCat || selectedCat;
    const ptObj = this.propertyTypesList().find(t => t.id === draft.propertyTypeId);
    const pcObj = draft.propertyCategoryId ? this.propertyCategoriesList().find(c => c.id === draft.propertyCategoryId) : undefined;

    const targetStock = draft.currentStock !== undefined ? Number(draft.currentStock) : undefined;
    const oldStock = Number(this.selectedItem()?.currentStock ?? 0);
    const stockNeedsAdjustment = targetStock !== undefined && !isNaN(targetStock) && targetStock !== oldStock;

    const payload: any = {
      id: id,
      sku: (draft.sku || '').trim(),
      itemName: (draft.name || '').trim(),
      categoryId: effectiveCat?.id,
      unitOfMeasure: draft.uom || 'PCS',
      minStockLevel: Number(draft.minStock) || 0,
      unitPrice: Number(draft.price) || 0,
      qrCode: draft.qrCode?.trim() || this.selectedItem()?.qrCode,
      status: (draft.isActive ?? true) ? 'Active' : 'Inactive',
      requiresInspection: false
    };

    this.isLoading.set(true);
    this.updateLocal(id, { ...draft, category: effectiveCat?.name || draft.category });

    this.itemService.updateItemMaster(id, payload).subscribe({
      next: (res: any) => {
        if (res?.success !== false) {
          const afterClassification = () => {
            if (stockNeedsAdjustment) {
              this.inventoryService.adjustStock({
                itemId: id,
                shelfId: '',
                adjustmentType: 'set',
                quantity: targetStock!,
                reason: 'Updated via Edit Item'
              }).subscribe({
                next: () => {
                  this.isLoading.set(false);
                  this.cancelAddForm();
                  this.isEditing.set(false);
                  this.showToast('Item updated successfully');
                  this.loadItems();
                },
                error: () => {
                  this.isLoading.set(false);
                  this.cancelAddForm();
                  this.isEditing.set(false);
                  this.showToast('Item details saved, but stock level adjustment failed.', 'error');
                  this.loadItems();
                }
              });
            } else {
              this.isLoading.set(false);
              this.cancelAddForm();
              this.isEditing.set(false);
              this.showToast('Item updated successfully');
              this.loadItems();
            }
          };
          this.itemService.setClassification(id, {
            propertyTypeId: draft.propertyTypeId || null,
            propertyTypeName: ptObj?.name || '',
            propertyCategoryId: draft.propertyCategoryId || null,
            propertyCategoryName: pcObj?.name || '',
          }).subscribe({ next: afterClassification, error: afterClassification });
        } else {
          this.isLoading.set(false);
          this.showToast(res?.message || 'Failed to update item in database.', 'error');
        }
      },
      error: (err: any) => {
        this.isLoading.set(false);
        const errMsg = err?.error?.message || err?.message || 'Failed to update item. Check server logs.';
        this.showToast(errMsg, 'error');
      }
    });
  }

  setNewItemField(field: string, value: any): void {
    const numFields = ['minStock', 'currentStock', 'price'];
    const v = numFields.includes(field) ? Number(value) : value;
    if (field === 'warehouseId') {
      this.newItem.update(n => ({ ...(n as any), warehouseId: v, shelfId: '' }));
      return;
    }
    if (field === 'category') {
      this.newItem.update(n => ({ ...(n as any), category: v, subCategoryId: '' }));
      this.loadSubCategoriesFor(String(v || ''));
      return;
    }
    if (field === 'qrCode') {
      this.newItem.update(n => ({ ...(n as any), qrCode: String(v || '') }));
      void this.refreshQrPreview(String(v || ''));
      return;
    }
    this.newItem.update(n => ({ ...(n as any), [field]: v }));
  }

  private async refreshQrPreview(raw: string): Promise<void> {
    const cleaned = (raw || '').trim();
    if (!cleaned) {
      this.qrPreviewUrl.set(null);
      return;
    }
    const url = await this.qrCodeService.toDataUrl(cleaned, 120);
    this.qrPreviewUrl.set(url);
  }

  openLookupQrScan(): void {
    this.qrScanTarget.set('lookup');
    this.showQrScanner.set(true);
  }

  openFormQrScan(): void {
    this.qrScanTarget.set('form');
    this.showQrScanner.set(true);
  }

  async onQrScanned(code: string): Promise<void> {
    this.showQrScanner.set(false);
    const cleaned = (code || '').trim();
    if (!cleaned) return;
    const decoded = this.qrCodeService.decodePayload(cleaned);

    if (this.qrScanTarget() === 'form') {
      this.newItem.update((n) => ({
        ...(n as any),
        qrCode: cleaned,
        name: n.name?.trim() ? n.name : decoded.name || n.name,
        sku: n.sku?.trim() ? n.sku : decoded.serialNumber || decoded.tagNumber || n.sku,
        price: (n.price ?? 0) > 0 ? n.price : decoded.unitPrice ?? n.price,
      }));
      await this.refreshQrPreview(cleaned);
      this.showToast('QR code applied to item form', 'success');
      return;
    }

    const needle = cleaned.toLowerCase();
    const matched = this.items().find(
      (i) =>
        (i.qrCode && i.qrCode.toLowerCase() === needle) ||
        i.sku.toLowerCase() === needle ||
        (i.id && i.id.toLowerCase() === needle) ||
        (decoded.tagNumber && i.sku.toLowerCase() === decoded.tagNumber.toLowerCase()) ||
        (decoded.serialNumber && i.sku.toLowerCase() === decoded.serialNumber.toLowerCase()),
    );
    if (matched) {
      this.openItemModal(matched);
      this.showToast(`Matched item: ${matched.name} (${matched.sku})`, 'success');
      return;
    }

    const dataUrl = await this.qrCodeService.toDataUrl(cleaned, 200);
    this.qrModalInfo.set({
      title: 'Decoded QR / Barcode',
      subtitle: 'No existing catalog item matched this code yet:',
      payload: cleaned,
      dataUrl,
      decoded,
    });
  }

  async viewItemQr(item: Item): Promise<void> {
    const payload = item.qrCode?.trim() || `PAS-ITEM:${item.sku}:${item.id || item.sku}`;
    const decoded = this.qrCodeService.decodePayload(payload);
    const dataUrl = await this.qrCodeService.toDataUrl(payload, 200);
    this.qrModalInfo.set({
      title: `${item.name} (${item.sku})`,
      subtitle: item.qrCode?.trim() ? 'Registered Item QR Code' : 'System-Generated QR Code',
      payload,
      dataUrl,
      decoded,
    });
  }

  async downloadCurrentQr(): Promise<void> {
    const info = this.qrModalInfo();
    if (!info) return;
    await this.qrCodeService.download(info.payload, info.title.split('(')[0].trim() || 'item-qr');
  }

  async downloadDetailQr(item: Item): Promise<void> {
    const payload = this.detailQrPayload() || item.qrCode?.trim() || `PAS-ITEM:${item.sku}:${item.id || item.sku}`;
    await this.qrCodeService.download(payload, item.name || item.sku || 'item-qr');
  }

  getShelfLabel(shelf: ShelfLocationDto | any): string {
    return (
      shelf.fullAddress ||
      shelf.shelfCode ||
      [shelf.aisle, shelf.rack, shelf.shelfNumber].filter(Boolean).join('-') ||
      shelf.shelfName ||
      shelf.id
    );
  }

  adjustStock(item: Item): void {
    this.adjustDraft.set({ itemId: item.id, adjustmentType: 'increase', quantity: 0, reason: '' });
    this.adjustModeBulk.set(false);
    this.showAdjustModal.set(true);
  }

  performAdjust(): void {
    if (this.adjustModeBulk()) {
      this.bulkAdjustDraft.set({ adjustmentType: this.adjustDraft().adjustmentType, quantity: this.adjustDraft().quantity, reason: this.adjustDraft().reason });
      this.performBulkAdjust();
      return;
    }
    const d = this.adjustDraft();
    if (!d.itemId || !d.adjustmentType || d.quantity === undefined || d.quantity === null || (d.adjustmentType !== 'set' && d.quantity <= 0)) {
      this.showToast('Please enter a valid quantity greater than 0.', 'error');
      return;
    }

    const req = { itemId: d.itemId, shelfId: '', adjustmentType: d.adjustmentType, quantity: d.quantity, reason: d.reason ?? '' };
    this.inventoryService.adjustStock(req).subscribe({
      next: () => {
        this.showAdjustModal.set(false);

        const currentItem = this.items().find(i => i.id === d.itemId) || this.selectedItem();
        const currentQty = currentItem?.currentStock ?? 0;
        let newQty = currentQty;
        if (d.adjustmentType === 'increase') newQty += (d.quantity ?? 0);
        else if (d.adjustmentType === 'decrease') newQty = Math.max(0, currentQty - (d.quantity ?? 0));
        else if (d.adjustmentType === 'set') newQty = Math.max(0, d.quantity ?? 0);

       const targetId = String(d.itemId).toLowerCase();
        this.items.update(list => list.map(i => {
          if (String(i.id).toLowerCase() === targetId) {
            const minStock = i.minStock ?? 0;
            return {
              ...i,
              currentStock: newQty,
              status: this.computeStatus(newQty, minStock)
            };
          }
          return i;
        }));

        if (this.selectedItem() && String(this.selectedItem()!.id).toLowerCase() === targetId) {
          const cur = this.selectedItem()!;
          this.selectedItem.set({
            ...cur,
            currentStock: newQty,
            status: this.computeStatus(newQty, cur.minStock ?? 0)
          });
        }

        this.showToast('Stock adjusted successfully');
        this.loadItems();
      },
      error: (err: any) => {
        this.showAdjustModal.set(false);
        const errMsg = err?.error?.message || err?.message || 'Failed to adjust stock on server. Check backend console.';
        this.showToast(errMsg, 'error');
      }
    });
  }

  setAdjustField(field: string, value: any): void {
    const numFields = ['quantity'];
    const v = numFields.includes(field) ? Number(value) : value;
    this.adjustDraft.update(d => ({ ...(d as any), [field]: v }));
  }

  viewStock(item: Item): void { this.openItemModal(item); }

  bulkExport(): void {
    const list = this.selectedIds().length ? this.filteredItems().filter(i => this.selectedIds().includes(i.id ?? i.sku)) : this.filteredItems();
    const rows = [['SKU','Name','Category','UOM','MinStock','Current','Status','Price'], ...list.map(i => [i.sku, i.name, i.category, i.uom, String(i.minStock), String(i.currentStock), i.status, String(i.price)])];
    const csv = rows.map(r => r.map(c => '"'+String(c).replace(/"/g,'""')+'"').join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'items_export.csv'; a.click();
    URL.revokeObjectURL(url);
    this.showToast('Exported successfully', 'info');
  }

  async generateQRCodes(): Promise<void> {
    const list = this.selectedIds().length ? this.filteredItems().filter(i => this.selectedIds().includes(i.id ?? i.sku)) : this.filteredItems();
    if (!list.length) {
      this.showToast('No items available to print QR codes.', 'info');
      return;
    }
    const entries = await Promise.all(
      list.map(async (i) => {
        const payload = i.qrCode?.trim() || `PAS-ITEM:${i.sku}:${i.id || i.sku}`;
        const dataUrl = await this.qrCodeService.toDataUrl(payload, 140);
        return { item: i, dataUrl };
      }),
    );
    const esc = (s: string) =>
      String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const html =
      '<style>body{font-family:sans-serif;padding:20px;background:#f8fafc}h1{text-align:center;color:#1e293b;margin-bottom:30px}.qr-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;max-width:1200px;margin:0 auto}.qr-card{background:white;border-radius:12px;padding:16px;text-align:center;box-shadow:0 4px 12px rgba(0,0,0,0.08);page-break-inside:avoid}.qr-card img{width:130px;height:130px;margin-bottom:10px}.qr-card .name{font-weight:700;color:#1e293b;margin-bottom:4px;font-size:14px}.qr-card .sku{color:#64748b;font-size:12px;font-family:monospace}</style><body><h1>Item QR Codes</h1><div class="qr-grid">' +
      entries.map(({ item, dataUrl }) => `<div class="qr-card"><img src="${dataUrl}" alt="${esc(item.sku)}"/><div class="name">${esc(item.name)}</div><div class="sku">${esc(item.sku)}</div></div>`).join('') +
      '</div><script>window.addEventListener("load",()=>setTimeout(()=>window.print(),300));</script></body></html>';
    const w = window.open('', '_blank');
    if (w) { w.document.write(html); w.document.close(); }
  }

  formatValue(value: number): string {
    if (value >= 1000000) return '$' + (value / 1000000).toFixed(2) + 'M';
    if (value >= 1000) return '$' + (value / 1000).toFixed(0) + 'K';
    return '$' + value.toString();
  }

  onIsActiveChange(checked: boolean): void {
    this.setNewItemField('isActive', checked);
  }

  onSelectAllChange(checked: boolean): void {
    if (checked) this.selectAll(); else this.clearSelection();
  }

  getProgressPercent(item: Item): number {
    if (item.minStock <= 0) return 100;
    const ratio = item.currentStock / item.minStock;
    return Math.min(Math.round(ratio * 100), 200);
  }
}
