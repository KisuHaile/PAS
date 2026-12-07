import { Component, signal, computed, inject, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { timeout, catchError } from 'rxjs/operators';
import { of } from 'rxjs';
import { CategoriesService } from '../../../../core/services/categories.service';
import { ItemMasterService, ItemMasterPaginatedResponse } from '../../../../core/services/item-master.service';
import { InventoryService } from '../../../../core/services/inventory.service';
import { WarehousesService, WarehouseDto } from '../../../../core/services/warehouses.service';
import { ShelvesService, ShelfLocationDto } from '../../../../core/services/shelves.service';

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
  uom: string;
  minStock: number;
  currentStock: number;
  status: 'Active' | 'Low Stock' | 'Out of Stock';
  price: number;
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
  imports: [CommonModule, FormsModule, NgxEchartsDirective],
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

  newItem = signal<Partial<Item & { isActive?: boolean; warehouseId?: string; shelfId?: string }>>({
    sku: '',
    name: '',
    category: '',
    uom: 'PCS',
    minStock: 0,
    currentStock: 0,
    price: 0,
    isActive: true,
    warehouseId: '',
    shelfId: '',
  });

  private readonly itemService = inject(ItemMasterService);
  private readonly inventoryService = inject(InventoryService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly shelvesService = inject(ShelvesService);

  categoriesList = signal<{ id: string; name: string }[]>([]);
  warehousesList = signal<WarehouseDto[]>([]);
  shelvesList = signal<ShelfLocationDto[]>([]);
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
    this.loadWarehouses();
    this.loadShelves();
    this.loadItems();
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
    this.categoriesService.getAll().subscribe({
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
  }

  loadItems(page = 1, pageSize = 50): void {
    this.itemService.getItemMasters(page, pageSize).subscribe({
      next: (res) => {
        if (res?.success && res.data) {
          const paginated = res.data as ItemMasterPaginatedResponse;
          const dt = paginated.items || [];
          const mapped = dt.map(i => {
            const curStock = Number(i.currentStock ?? (i as any).stockQuantity ?? 0);
            const minStk = Number(i.minStockLevel ?? 0);
            return {
              id: String(i.id),
              sku: i.sku,
              name: i.itemName,
              category: i.categoryName || 'Uncategorized',
              uom: i.unitOfMeasure || 'PCS',
              minStock: minStk,
              currentStock: curStock,
              status: this.computeStatus(curStock, minStk),
              price: Number((i as any).unitPrice ?? (i as any).price ?? 0)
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
    this.newItem.set({
      sku: '',
      name: '',
      category: '',
      uom: 'PCS',
      minStock: 0,
      currentStock: 0,
      price: 0,
      isActive: true,
      warehouseId: '',
      shelfId: '',
    });
    this.showAddForm.set(true);
  }

  cancelAddForm(): void {
    this.showAddForm.set(false);
    this.isEditing.set(false);
  }

  openBulkImportModal(): void { this.showBulkImportModal.set(true); }
  closeBulkImportModal(): void { this.showBulkImportModal.set(false); }

  editItem(item: Item): void {
    this.isEditing.set(true);
    const catObj = this.categoriesList().find(c => c.name === item.category || c.id === item.category);
    this.newItem.set({
      sku: item.sku,
      name: item.name,
      category: catObj ? catObj.id : (this.categoriesList()[0]?.id || ''),
      uom: item.uom,
      minStock: item.minStock,
      currentStock: item.currentStock,
      price: item.price,
      isActive: item.status !== 'Out of Stock'
    });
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

    const initialStock = Number(draft.currentStock ?? 0);
    if (initialStock > 0 && (!draft.warehouseId || !draft.shelfId)) {
      this.showToast('Please select a Warehouse and Shelf Location for the initial stock.', 'error');
      return;
    }

    const selectedCat = this.categoriesList().find(c => c.id === draft.category || c.name === draft.category)
      || this.categoriesList()[0];

    this.isLoading.set(true);

    const payload: any = {
      sku: draft.sku.trim(),
      itemName: draft.name.trim(),
      categoryId: selectedCat?.id,
      categoryName: selectedCat?.name || draft.category,
      unitOfMeasure: draft.uom || 'PCS',
      minStockLevel: draft.minStock ?? 0,
      initialStock,
      currentStock: initialStock,
      warehouseId: draft.warehouseId || undefined,
      shelfId: draft.shelfId || undefined,
      unitPrice: draft.price ?? 0,
      status: (draft.isActive ?? true) ? 'Active' : 'Inactive'
    };

    this.itemService.createItemMaster(payload).subscribe({
      next: (res: any) => {
        this.isLoading.set(false);
        if (res?.success) {
          this.cancelAddForm();
          this.newItem.set({
            sku: '',
            name: '',
            category: '',
            uom: 'PCS',
            minStock: 0,
            currentStock: 0,
            price: 0,
            isActive: true,
            warehouseId: '',
            shelfId: '',
          });
          this.showToast('Item created and saved successfully');
          this.loadItems();
        } else {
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

    const selectedCat = this.categoriesList().find(c => c.id === draft.category || c.name === draft.category)
      || this.categoriesList()[0];

    const targetStock = draft.currentStock !== undefined ? Number(draft.currentStock) : undefined;
    const oldStock = Number(this.selectedItem()?.currentStock ?? 0);
    const stockNeedsAdjustment = targetStock !== undefined && !isNaN(targetStock) && targetStock !== oldStock;

    const payload: any = {
      id: id,
      sku: (draft.sku || '').trim(),
      itemName: (draft.name || '').trim(),
      categoryId: selectedCat?.id,
      unitOfMeasure: draft.uom || 'PCS',
      minStockLevel: Number(draft.minStock) || 0,
      unitPrice: Number(draft.price) || 0,
      status: (draft.isActive ?? true) ? 'Active' : 'Inactive',
      requiresInspection: false
    };

    this.isLoading.set(true);
    this.updateLocal(id, { ...draft, category: selectedCat?.name || draft.category });

    this.itemService.updateItemMaster(id, payload).subscribe({
      next: (res: any) => {
        if (res?.success !== false) {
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
    this.newItem.update(n => ({ ...(n as any), [field]: v }));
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

  generateQRCodes(): void {
    const list = this.selectedIds().length ? this.filteredItems().filter(i => this.selectedIds().includes(i.id ?? i.sku)) : this.filteredItems();
    const html = '<style>body{font-family:sans-serif;padding:20px;background:#f8fafc}h1{text-align:center;color:#1e293b;margin-bottom:30px}.qr-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;max-width:1200px;margin:0 auto}.qr-card{background:white;border-radius:12px;padding:20px;text-align:center;box-shadow:0 4px 12px rgba(0,0,0,0.08)}.qr-card svg{width:120px;height:120px;margin-bottom:12px}.qr-card .name{font-weight:700;color:#1e293b;margin-bottom:4px;font-size:14px}.qr-card .sku{color:#94a3b8;font-size:12px;font-family:monospace}</style><body><h1>Item QR Codes</h1><div class="qr-grid">' + list.map(i => '<div class="qr-card"><svg width="120" height="120" viewBox="0 0 100 100"><rect width="100" height="100" fill="white"/><path d="M10 10h15v15H10zM25 10h5v15h-5zM35 10h15v15H35zM55 10h15v15H55zM75 10h15v15H75zM10 25h15v5H10zM55 25h5v15h-5zM65 25h5v5h-5zM75 25h15v5H75zM90 25h5v5h-5zM10 35h15v15H10zM30 35h5v15h-5zM40 35h5v5h-5zM50 35h5v5h-5zM60 35h5v5h-5zM70 35h15v5H70zM90 35h5v5h-5zM30 45h5v5h-5zM40 45h5v5h-5zM50 45h5v5h-5zM60 45h5v5h-5zM70 45h15v5H70zM10 55h15v15H10zM30 55h5v5h-5zM40 55h5v5h-5zM50 55h5v5h-5zM60 55h5v5h-5zM70 55h5v5h-5zM80 55h5v5h-5zM90 55h5v5h-5zM10 75h15v15H10zM30 75h15v5H30zM50 75h5v5h-5zM60 75h15v15H60zM30 85h5v5h-5zM40 85h15v5H40zM80 85h5v5h-5z" fill="black"/></svg><div class="name">'+i.name+'</div><div class="sku">'+i.sku+'</div></div>').join('') + '</div></body></html>';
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
