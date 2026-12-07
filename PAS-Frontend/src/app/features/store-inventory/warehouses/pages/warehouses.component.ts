import { Component, signal, computed, inject, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, PieChart } from 'echarts/charts';
import { TooltipComponent, GridComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { WarehousesService, WarehouseDto } from '../../../../core/services/warehouses.service';
import { ShelvesService } from '../../../../core/services/shelves.service';
import { AuthService } from '../../../../core/services/auth.service';
import { UsersService } from '../../../../core/services/users.service';
import { LocationMapPickerComponent, MapPickedLocation } from '../../../../shared/components/location-map-picker/location-map-picker.component';

echarts.use([BarChart, PieChart, TooltipComponent, GridComponent, LegendComponent, CanvasRenderer]);

interface Warehouse {
  id: string;
  name: string;
  code: string;
  location: string;
  items: number;
  value: number;
  capacity: number;
  occupancy: number;
  shelfCount: number;
  status: 'Active' | 'Limited' | 'Inactive';
  managerName: string;
  contactNumber: string;
  createdAt: string;
  description: string;
}

type ModalMode = 'add-edit' | 'detail' | 'delete' | null;

interface ShelfInfo {
  label: string;
  items: number;
  occupancy: number;
}

@Component({
  selector: 'app-warehouses',
  standalone: true,
  imports: [CommonModule, FormsModule, NgxEchartsDirective, LocationMapPickerComponent],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './warehouses.component.html',
  styleUrls: ['./warehouses.component.scss']
})
export class WarehousesComponent {
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly shelvesService = inject(ShelvesService);
  private readonly usersService = inject(UsersService);

  showMapPicker = signal(false);
  mapLat = signal('');
  mapLng = signal('');
  storekeeperNames = signal<string[]>([]);

  readonly isStorekeeperMode = computed(() => {
    if (this.router.url.startsWith('/storekeeper')) return true;
    const roles = (this.authService.getCurrentUser()?.roles ?? []).map((r) =>
      r.toLowerCase().replace(/[^a-z]/g, ''),
    );
    return roles.includes('storekeeper') && !roles.includes('admin') && !roles.includes('manager');
  });

  searchTerm = signal('');
  statusFilter = signal('All');
  page = signal(1);
  pageSize = 10;
  isLoading = signal(false);
  loadError = signal<string | null>(null);
  notification = signal<{ type: string; message: string } | null>(null);
  showModal = signal(false);
  modalMode = signal<ModalMode>(null);
  selectedWarehouse = signal<Warehouse | null>(null);
  warehouseToDelete = signal<Warehouse | null>(null);

  statuses = ['All', 'Active', 'Limited', 'Inactive'];

  modalForm = {
    warehouseName: '',
    warehouseCode: '',
    location: '',
    capacity: 10000,
    managerName: '',
    contactNumber: '',
    description: '',
    isActive: true,
  };

  formErrors = signal<Record<string, string>>({});
  warehouses = signal<Warehouse[]>([]);
  bulkSelection = signal<Set<string>>(new Set());

  statusDistribution = computed(() => {
    const whs = this.warehouses();
    const active = whs.filter(w => w.status === 'Active').length;
    const limited = whs.filter(w => w.status === 'Limited').length;
    const inactive = whs.filter(w => w.status === 'Inactive').length;
    const total = whs.length || 1;
    return { active, limited, inactive, total };
  });

  totalWarehouses = computed(() => this.warehouses().length);
  totalItems = computed(() => this.warehouses().reduce((sum, w) => sum + w.items, 0));
  totalValue = computed(() => this.warehouses().reduce((sum, w) => sum + w.value, 0));
  avgOccupancy = computed(() => {
    const whs = this.warehouses();
    if (whs.length === 0) return 0;
    return Math.round(whs.reduce((sum, w) => sum + w.occupancy, 0) / whs.length);
  });
  activeWarehouseCount = computed(() => this.warehouses().filter(w => w.status === 'Active').length);
  capacityUtilization = computed(() => {
    const whs = this.warehouses();
    if (whs.length === 0) return 0;
    const totalCap = whs.reduce((sum, w) => sum + w.capacity, 0);
    if (totalCap === 0) return 0;
    const totalItems = whs.reduce((sum, w) => sum + w.items, 0);
    return Math.round((totalItems / totalCap) * 100);
  });

  filteredWarehouses = computed(() => {
    const search = this.searchTerm().toLowerCase();
    const status = this.statusFilter();
    return this.warehouses().filter(w => {
      const matchesSearch = !search ||
        w.name.toLowerCase().includes(search) ||
        w.code.toLowerCase().includes(search) ||
        w.location.toLowerCase().includes(search);
      const matchesStatus = status === 'All' || w.status === status;
      return matchesSearch && matchesStatus;
    });
  });

  totalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredWarehouses().length / this.pageSize))
  );

  pagedWarehouses = computed(() => {
    const start = (this.page() - 1) * this.pageSize;
    return this.filteredWarehouses().slice(start, start + this.pageSize);
  });

  selectAllChecked = computed(() => {
    const paged = this.pagedWarehouses();
    const selected = this.bulkSelection();
    return paged.length > 0 && paged.every(w => selected.has(w.id));
  });

  showBulkActions = computed(() => this.bulkSelection().size > 0);

  detailShelves = signal<ShelfInfo[]>([]);

  occupancyChartOptions = computed(() => {
    const whs = this.warehouses();
    if (whs.length === 0) return {};
    const names = [...whs].map(w => w.name).reverse();
    const values = [...whs].map(w => w.occupancy).reverse();
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: { name: string; value: number }[]) => {
          const p = params[0];
          return `<strong>${p.name}</strong><br/>Occupancy: <strong>${p.value}%</strong>`;
        }
      },
      grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
      xAxis: {
        type: 'value',
        max: 100,
        axisLabel: { fontSize: 10, color: '#94a3b8' },
        splitLine: { lineStyle: { color: '#1e293b', type: 'dashed' } },
        axisLine: { show: false }
      },
      yAxis: {
        type: 'category',
        data: names,
        axisLabel: { fontSize: 10, color: '#94a3b8', fontWeight: 600 },
        axisLine: { show: false },
        axisTick: { show: false }
      },
      series: [{
        type: 'bar',
        data: values.map((v: number) => ({
          value: v,
          itemStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
              { offset: 0, color: this.getOccupancyColor(v) + '44' },
              { offset: 1, color: this.getOccupancyColor(v) }
            ]),
            borderRadius: [0, 6, 6, 0]
          }
        })),
        barWidth: 14,
        barMaxWidth: 20,
        animationDuration: 1200,
        animationEasing: 'cubicOut'
      }]
    };
  });

  statusChartOptions = computed(() => {
    const dist = this.statusDistribution();
    if (dist.total === 0) return {};
    return {
      tooltip: {
        trigger: 'item',
        formatter: (p: { name: string; value: number; percent: number }) =>
          `<strong>${p.name}</strong><br/>${p.value} warehouse${p.value !== 1 ? 's' : ''} (<strong>${p.percent}%</strong>)`
      },
      series: [{
        type: 'pie',
        radius: ['55%', '75%'],
        avoidLabelOverlap: true,
        center: ['50%', '50%'],
        label: {
          show: true,
          position: 'outside',
          formatter: '{b}\n{d}%',
          fontSize: 11,
          fontWeight: 600,
          color: '#94a3b8',
          lineHeight: 16
        },
        labelLine: { length: 12, length2: 8, lineStyle: { color: '#334155' } },
        emphasis: {
          itemStyle: { shadowBlur: 10, shadowOffsetX: 0, shadowColor: 'rgba(0,0,0,0.3)' }
        },
        data: [
          { value: dist.active, name: 'Active', itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#34d399' }, { offset: 1, color: '#10b981' }]) } },
          { value: dist.limited, name: 'Limited', itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#fbbf24' }, { offset: 1, color: '#f59e0b' }]) } },
          { value: dist.inactive, name: 'Inactive', itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#f87171' }, { offset: 1, color: '#ef4444' }]) } },
        ],
        animationDuration: 1000,
        animationEasing: 'cubicOut'
      }]
    };
  });

  constructor() {
    effect(() => {
      if (this.notification()) {
        setTimeout(() => this.notification.set(null), 4000);
      }
    });
    this.loadWarehouses();
    this.loadStorekeepers();
  }

  private loadStorekeepers(): void {
    this.usersService.getUsers(1, 200).subscribe({
      next: (res: any) => {
        const raw = res?.data?.items ?? (Array.isArray(res?.data) ? res.data : []);
        const storekeepers = (raw || []).filter((u: any) =>
          String(u.roleName || u.role || '').toLowerCase().includes('store'),
        );
        const source = storekeepers.length > 0 ? storekeepers : raw;
        const names = Array.from(
          new Set(
            (source || [])
              .map((u: any) => String(u.employeeName || u.fullName || u.username || '').trim())
              .filter(Boolean),
          ),
        ) as string[];
        this.storekeeperNames.set(names);
      },
      error: () => this.storekeeperNames.set([]),
    });
  }

  onMapLocationPicked(picked: MapPickedLocation): void {
    this.mapLat.set(picked.latitude);
    this.mapLng.set(picked.longitude);
    const label = picked.displayName || picked.addressLine1 || picked.city;
    this.modalForm.location = label
      ? `${label} (${picked.latitude}, ${picked.longitude})`
      : `${picked.latitude}, ${picked.longitude}`;
  }

  loadWarehouses(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.bulkSelection.set(new Set());

    this.warehousesService.getAll().subscribe({
      next: (response: any) => {
        const rows = Array.isArray(response?.data) ? response.data : [];
        this.warehouses.set(
          rows.map((wh: any) => {
            const itemCount = Number(wh.itemCount ?? wh.itemsCount ?? 0);
            const totalQty = Number(wh.totalQuantity ?? wh.currentUtilization ?? 0);
            const capacity = Number(wh.capacity) || 0;
            const stockValue = Number(wh.totalStockValue ?? 0);
            const occupancy = capacity > 0 ? Math.min(100, Math.round((totalQty / capacity) * 100)) : 0;
            return {
              id: wh.id,
              name: wh.warehouseName || wh.name || 'Unnamed',
              code: wh.warehouseCode || wh.locationCode || wh.code || '—',
              location: wh.city || wh.location || wh.address || '',
              items: itemCount > 0 ? itemCount : totalQty,
              value: stockValue,
              capacity: capacity,
              occupancy: occupancy,
              shelfCount: Number(wh.shelfCount) || 0,
              status: wh.isActive !== false ? 'Active' : 'Inactive' as 'Active' | 'Inactive',
              managerName: wh.managerName || wh.contactPerson || '',
              contactNumber: wh.contactNumber || wh.contactPhone || '',
              createdAt: wh.createdAt || new Date().toISOString(),
              description: wh.description || '',
            };
          }),
        );

        this.page.set(1);
        this.isLoading.set(false);
      },
      error: (error: unknown) => {
        console.error('Error loading warehouses:', error);
        this.warehouses.set([]);
        this.page.set(1);
        this.isLoading.set(false);
        this.notification.set({
          type: 'error',
          message: 'Unable to connect to the warehouse service. Please check your backend connection.'
        });
      },
    });
  }

  onSearchChange(value: string): void {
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
    this.page.set(1);
  }

  goToPage(p: number): void {
    if (p >= 1 && p <= this.totalPages()) {
      this.page.set(p);
    }
  }

  toggleSelect(id: string): void {
    this.bulkSelection.update(sel => {
      const next = new Set(sel);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  toggleSelectAll(): void {
    this.bulkSelection.update(sel => {
      const paged = this.pagedWarehouses();
      const allSelected = paged.every(w => sel.has(w.id));
      if (allSelected) {
        const next = new Set(sel);
        paged.forEach(w => next.delete(w.id));
        return next;
      } else {
        const next = new Set(sel);
        paged.forEach(w => next.add(w.id));
        return next;
      }
    });
  }

  deleteSelected(): void {
    const selected = this.bulkSelection();
    if (selected.size === 0) return;
    const count = selected.size;
    this.warehouses.update(whs => whs.filter(w => !selected.has(w.id)));
    this.notification.set({ type: 'success', message: `${count} warehouse${count !== 1 ? 's' : ''} deleted successfully.` });
    this.bulkSelection.set(new Set());
    this.page.set(1);
  }

  openAddModal(): void {
    if (this.isStorekeeperMode()) {
      this.notification.set({ type: 'error', message: 'Adding warehouses is forbidden in the Storekeeper workspace.' });
      return;
    }
    this.selectedWarehouse.set(null);
    this.showMapPicker.set(false);
    this.mapLat.set('');
    this.mapLng.set('');
    this.modalForm = {
      warehouseName: '',
      warehouseCode: '',
      location: '',
      capacity: 10000,
      managerName: '',
      contactNumber: '',
      description: '',
      isActive: true,
    };
    this.formErrors.set({});
    this.modalMode.set('add-edit');
    this.showModal.set(true);
  }

  openEditModal(warehouse: Warehouse): void {
    this.selectedWarehouse.set(warehouse);
    this.showMapPicker.set(false);
    this.mapLat.set('');
    this.mapLng.set('');
    this.modalForm = {
      warehouseName: warehouse.name,
      warehouseCode: warehouse.code,
      location: warehouse.location,
      capacity: warehouse.capacity,
      managerName: warehouse.managerName,
      contactNumber: warehouse.contactNumber,
      description: warehouse.description || '',
      isActive: warehouse.status === 'Active',
    };
    this.formErrors.set({});
    this.modalMode.set('add-edit');
    this.showModal.set(true);
  }

  openDetailModal(warehouse: Warehouse): void {
    this.selectedWarehouse.set(warehouse);
    this.detailShelves.set([]);
    this.modalMode.set('detail');
    this.showModal.set(true);

    this.shelvesService.getAll({ warehouseId: warehouse.id, pageSize: 200 }).subscribe({
      next: (res: any) => {
        const raw = res?.data;
        const list: any[] = Array.isArray(raw)
          ? raw
          : Array.isArray(raw?.items)
            ? raw.items
            : [];

        const mapped: ShelfInfo[] = list.map((s: any) => {
          const totalQty = Number(s.totalQuantity ?? s.currentQuantity ?? 0);
          const cap = Number(s.capacity) > 0 ? Number(s.capacity) : Math.max(100, totalQty);
          const occ = totalQty > 0 ? Math.min(100, Math.round((totalQty / cap) * 100)) : 0;
          const label = s.fullAddress || (s.aisle && s.rack ? `${s.aisle}-${s.rack}` : s.shelfCode || 'Shelf');

          return {
            label,
            items: Number(s.itemCount ?? s.currentQuantity ?? totalQty),
            occupancy: occ,
          };
        });

        this.detailShelves.set(mapped);
      },
      error: (err) => {
        console.error('Failed to load shelves for warehouse detail:', err);
        this.detailShelves.set([]);
      }
    });
  }

  openDeleteModal(warehouse: Warehouse): void {
    this.warehouseToDelete.set(warehouse);
    this.modalMode.set('delete');
    this.showModal.set(true);
  }

  closeModal(): void {
    this.showModal.set(false);
    this.modalMode.set(null);
    this.selectedWarehouse.set(null);
    this.warehouseToDelete.set(null);
    this.formErrors.set({});
  }

  validateForm(): boolean {
    const errors: Record<string, string> = {};
    if (!this.modalForm.warehouseName.trim()) errors['warehouseName'] = 'Warehouse name is required';
    if (!this.modalForm.warehouseCode.trim()) errors['warehouseCode'] = 'Warehouse code is required';
    if (!this.modalForm.location.trim()) errors['location'] = 'Location is required';
    if (this.modalForm.capacity <= 0) errors['capacity'] = 'Capacity must be greater than 0';
    this.formErrors.set(errors);
    return Object.keys(errors).length === 0;
  }

  saveWarehouse(): void {
    if (!this.validateForm()) return;
    const editing = this.selectedWarehouse();

    if (editing) {
      const updatePayload: any = {
        id: editing.id,
        warehouseName: this.modalForm.warehouseName.trim(),
        locationCode: this.modalForm.warehouseCode.trim(),
        warehouseCode: this.modalForm.warehouseCode.trim(),
        location: this.modalForm.location.trim(),
        address: this.modalForm.location.trim(),
        capacity: Number(this.modalForm.capacity) || 10000,
        contactPerson: this.modalForm.managerName?.trim() || '',
        contactPhone: this.modalForm.contactNumber?.trim() || '',
        managerName: this.modalForm.managerName?.trim() || '',
        contactNumber: this.modalForm.contactNumber?.trim() || '',
        description: this.modalForm.description?.trim() || '',
        isActive: this.modalForm.isActive,
      };

      this.isLoading.set(true);
      this.warehousesService.update(updatePayload).subscribe({
        next: (res: any) => {
          this.isLoading.set(false);
          if (res?.success !== false) {
            this.notification.set({ type: 'success', message: `Warehouse "${updatePayload.warehouseName}" updated successfully.` });
            this.closeModal();
            this.loadWarehouses();
          } else {
            alert('Failed to update warehouse: ' + (res?.message || 'Unknown error'));
          }
        },
        error: (err: any) => {
          this.isLoading.set(false);
          const msg = err.error?.message || 'Error updating warehouse';
          alert(msg);
        }
      });
    } else {
      const createPayload: any = {
        warehouseName: this.modalForm.warehouseName.trim(),
        locationCode: this.modalForm.warehouseCode.trim(),
        warehouseCode: this.modalForm.warehouseCode.trim(),
        location: this.modalForm.location.trim(),
        address: this.modalForm.location.trim(),
        capacity: Number(this.modalForm.capacity) || 10000,
        contactPerson: this.modalForm.managerName?.trim() || '',
        contactPhone: this.modalForm.contactNumber?.trim() || '',
        managerName: this.modalForm.managerName?.trim() || '',
        contactNumber: this.modalForm.contactNumber?.trim() || '',
        description: this.modalForm.description?.trim() || '',
      };

      this.isLoading.set(true);
      this.warehousesService.create(createPayload).subscribe({
        next: (res: any) => {
          this.isLoading.set(false);
          if (res?.success !== false) {
            this.notification.set({ type: 'success', message: `Warehouse "${createPayload.warehouseName}" created successfully.` });
            this.closeModal();
            this.loadWarehouses();
          } else {
            alert('Failed to create warehouse: ' + (res?.message || 'Unknown error'));
          }
        },
        error: (err: any) => {
          this.isLoading.set(false);
          const msg = err.error?.message || 'Error creating warehouse';
          alert(msg);
        }
      });
    }
  }

  confirmDelete(): void {
    const wh = this.warehouseToDelete();
    if (!wh) return;

    this.isLoading.set(true);
    this.warehousesService.delete(wh.id).subscribe({
      next: (res: any) => {
        this.isLoading.set(false);
        if (res?.success !== false) {
          this.notification.set({ type: 'success', message: `Warehouse "${wh.name}" deleted successfully.` });
          this.closeModal();
          this.loadWarehouses();
        } else {
          alert('Failed to delete warehouse: ' + (res?.message || 'Unknown error'));
        }
      },
      error: (err: any) => {
        this.isLoading.set(false);
        const msg = err.error?.message || 'Cannot delete warehouse with existing inventory or shelves.';
        alert(msg);
      }
    });
  }

  exportCSV(): void {
    const whs = this.filteredWarehouses();
    const header = 'Name,Code,Location,Items,Stock Value,Capacity,Occupancy %,Status,Storekeeper,Contact,Created';
    const rows = whs.map(w =>
      `"${w.name}","${w.code}","${w.location}",${w.items},${w.value},${w.capacity},${w.occupancy},"${w.status}","${w.managerName}","${w.contactNumber}","${w.createdAt}"`
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `warehouses_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.notification.set({ type: 'success', message: `Exported ${whs.length} warehouses to CSV.` });
  }

  getOccupancyColor(occ: number): string {
    if (occ >= 80) return '#dc2626';
    if (occ >= 60) return '#f59e0b';
    if (occ >= 30) return '#10b981';
    return '#6b7280';
  }

  getStatusIcon(status: string): string {
    const icons: Record<string, string> = {
      Active: 'bi-check-circle-fill',
      Limited: 'bi-exclamation-triangle-fill',
      Inactive: 'bi-x-circle-fill',
    };
    return icons[status] || 'bi-question-circle';
  }

  getStatusBadgeClass(status: string): string {
    const classes: Record<string, string> = {
      Active: 'badge-active',
      Limited: 'badge-limited',
      Inactive: 'badge-inactive',
    };
    return classes[status] || 'badge-inactive';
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
    return this.selectedWarehouse() !== null;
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
