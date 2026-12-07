import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, PieChart, LineChart, GaugeChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent, TitleComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { ShelvesService, ShelfLocationDto, CreateShelfLocationRequest } from '../../../../core/services/shelves.service';
import { WarehousesService, WarehouseDto } from '../../../../core/services/warehouses.service';
import { InventoryService } from '../../../../core/services/inventory.service';
import { AuthService } from '../../../../core/services/auth.service';
import { QrCodeService, DecodedQrPayload } from '../../../../core/services/qr-code.service';
import { QrScannerModalComponent } from '../../../../shared/components/qr-scanner-modal/qr-scanner-modal.component';

echarts.use([PieChart, BarChart, LineChart, GaugeChart, TooltipComponent, GridComponent, LegendComponent, TitleComponent, CanvasRenderer]);

export interface ShelfRow {
  id: string;
  code: string;
  location: string;
  items: number;
  value: number;
  occupancy: number;
  category: string;
  isActive: boolean;
  raw: ShelfLocationDto;
}

@Component({
  selector: 'app-shelf-management',
  standalone: true,
  imports: [CommonModule, FormsModule, NgxEchartsDirective, QrScannerModalComponent],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './shelf-management.component.html',
  styleUrls: ['./shelf-management.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShelfManagementComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly qrCodeService = inject(QrCodeService);
  private readonly shelvesService = inject(ShelvesService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly inventoryService = inject(InventoryService);

  readonly isStorekeeperMode = computed(() => {
    if (this.router.url.startsWith('/storekeeper')) return true;
    const roles = (this.authService.getCurrentUser()?.roles ?? []).map((r) =>
      r.toLowerCase().replace(/[^a-z]/g, ''),
    );
    return roles.includes('storekeeper') && !roles.includes('admin') && !roles.includes('manager');
  });

  showQrScanner = signal(false);
  qrModalInfo = signal<{ title: string; subtitle: string; payload: string; dataUrl: string; decoded: DecodedQrPayload } | null>(null);

  warehouses = signal<WarehouseDto[]>([]);
  selectedWarehouseId = signal<string>('');
  searchTerm = signal('');
  aisleFilter = signal('All Aisles');

  shelfRows = signal<ShelfRow[]>([]);
  qtyByShelfId = signal<Record<string, number>>({});
  sourceShelfId = signal<string>('');
  targetShelfId = signal<string>('');
  sourceShelfItems = signal<any[]>([]);
  selectedItemToMove = signal<any | null>(null);
  moveQuantity = signal<number>(1);
  moveInProgress = signal<boolean>(false);
  rearrangeOption = signal<'category' | 'frequency' | 'reset'>('category');
  rearrangedList = signal<ShelfRow[]>([]);
  previewNotice = signal<string | null>(null);

  loading = signal(false);
  loadingWarehouses = signal(false);
  error = signal<string | null>(null);

  showAddShelfModal = signal(false);
  editingShelfId = signal<string | null>(null);
  showShelfDetailsModal = signal(false);
  showRearrangeModal = signal(false);
  showMoveItemsModal = signal(false);
  selectedShelf = signal<ShelfRow | null>(null);
  saving = signal(false);

  addForm = {
    shelfCode: '',
    shelfName: '',
    aisle: '',
    section: '',
    level: '',
    position: '',
    capacity: 500,
    description: '',
    isActive: true,
  };

  readonly aislesList = computed(() => ['All Aisles', ...this.aisleNames()]);

  readonly selectedWarehouseLabel = computed(() => {
    const id = this.selectedWarehouseId();
    const w = this.warehouses().find((x) => x.id === id);
    if (!w) return 'Warehouse';
    return w.warehouseCode ? `${w.warehouseName} (${w.warehouseCode})` : w.warehouseName;
  });

  readonly totalShelves = computed(() => this.shelfRows().length);
  readonly occupiedShelves = computed(() =>
    this.shelfRows().filter((r) => r.items > 0 || (r.raw.currentUtilization ?? 0) > 0).length,
  );
  readonly emptyShelves = computed(() => this.totalShelves() - this.occupiedShelves());
  readonly utilizationPct = computed(() => {
    const rows = this.shelfRows();
    if (!rows.length) return 0;
    const sum = rows.reduce((a, r) => a + r.occupancy, 0);
    return Math.round(sum / rows.length);
  });

  readonly totalCapacity = computed(() =>
    this.shelfRows().reduce((a, r) => a + (r.raw.capacity ?? 0), 0),
  );

  readonly totalItemsOnHand = computed(() =>
    this.shelfRows().reduce((a, r) => a + r.items, 0),
  );

  readonly activeShelves = computed(() =>
    this.shelfRows().filter(r => r.isActive).length,
  );

  readonly categoryBreakdown = computed(() => {
    const map: Record<string, number> = {};
    for (const r of this.shelfRows()) {
      const cat = r.category && r.category !== '—' ? r.category : 'Uncategorized';
      map[cat] = (map[cat] || 0) + 1;
    }
    return map;
  });

  readonly occupancyDistribution = computed(() => {
    const rows = this.filteredRows();
    const buckets = [0, 0, 0, 0];
    for (const r of rows) {
      const pct = r.occupancy;
      if (pct <= 25) buckets[0]++;
      else if (pct <= 50) buckets[1]++;
      else if (pct <= 75) buckets[2]++;
      else buckets[3]++;
    }
    return buckets;
  });

  readonly aisleNames = computed(() => {
    const names = new Set<string>();
    for (const r of this.filteredRows()) {
      const a = r.raw.aisle;
      if (a) names.add(a);
    }
    return Array.from(names).sort();
  });

  readonly aisleOccupancy = computed(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const r of this.filteredRows()) {
      const aisle = r.raw.aisle || 'Unknown';
      const cur = map.get(aisle) ?? { sum: 0, count: 0 };
      cur.sum += r.occupancy;
      cur.count++;
      map.set(aisle, cur);
    }
    return Array.from(map.entries()).map(([name, { sum, count }]) => ({
      name,
      avg: Math.round(sum / count),
    }));
  });

  readonly pieChartOpts = computed<Record<string, unknown>>(() => {
    const dist = this.occupancyDistribution();
    const total = dist.reduce((a, b) => a + b, 0);
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      graphic: [{
        type: 'text', left: 'center', top: 'center',
        style: { text: `${total}`, fill: '#1e293b', fontSize: 24, fontWeight: 800, fontFamily: 'Inter, sans-serif' },
      }],
      series: [{
        type: 'pie', radius: ['50%', '75%'], center: ['50%', '50%'],
        avoidLabelOverlap: false,
        label: { show: true, position: 'outside', formatter: '{b}\n{d}%', color: '#94a3b8', fontSize: 11, lineHeight: 16, fontWeight: 600 },
        emphasis: { itemStyle: { shadowBlur: 15, shadowOffsetX: 0, shadowColor: 'rgba(0,0,0,0.2)' } },
        animationDuration: 1000, animationEasing: 'cubicOut',
        data: [
          { name: '0-25%', value: dist[0], itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#ef4444' }, { offset: 1, color: '#dc2626' }]) } },
          { name: '25-50%', value: dist[1], itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#f59e0b' }, { offset: 1, color: '#d97706' }]) } },
          { name: '50-75%', value: dist[2], itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#3b82f6' }, { offset: 1, color: '#2563eb' }]) } },
          { name: '75-100%', value: dist[3], itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: '#10b981' }, { offset: 1, color: '#059669' }]) } },
        ],
      }],
    };
  });

  readonly barChartOpts = computed<Record<string, unknown>>(() => {
    const data = this.aisleOccupancy();
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: '{b}: {c}%' },
      grid: { left: '3%', right: '5%', bottom: '15%', top: '8%', containLabel: true },
      xAxis: { type: 'category', data: data.map(d => d.name), axisLabel: { color: '#94a3b8', fontWeight: 600, rotate: data.length > 4 ? 25 : 0 }, axisLine: { show: false }, axisTick: { show: false } },
      yAxis: { type: 'value', max: 100, axisLabel: { color: '#94a3b8', formatter: '{value}%' }, splitLine: { lineStyle: { color: 'rgba(148,163,184,0.12)' } } },
      series: [{
        type: 'bar', data: data.map(d => ({
          value: d.avg,
          itemStyle: { color: d.avg >= 75 ? new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: '#10b981' }, { offset: 1, color: '#059669' }]) : d.avg >= 50 ? new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: '#3b82f6' }, { offset: 1, color: '#2563eb' }]) : d.avg >= 25 ? new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: '#f59e0b' }, { offset: 1, color: '#d97706' }]) : new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: '#ef4444' }, { offset: 1, color: '#dc2626' }]), borderRadius: [6, 6, 0, 0] },
        })),
        barWidth: '55%', animationDuration: 800, animationEasing: 'elasticOut',
      }],
    };
  });

  readonly gaugeChartOpts = computed<Record<string, unknown>>(() => {
    const pct = this.utilizationPct();
    return {
      tooltip: { formatter: '{b}: {c}%' },
      series: [{
        type: 'gauge', startAngle: 210, endAngle: -30,
        center: ['50%', '55%'], radius: '85%',
        min: 0, max: 100,
        progress: { show: true, width: 10, itemStyle: { color: pct >= 75 ? '#10b981' : pct >= 50 ? '#3b82f6' : pct >= 25 ? '#f59e0b' : '#ef4444' } },
        axisLine: { lineStyle: { width: 10, color: [[0.25, '#ef4444'], [0.5, '#f59e0b'], [0.75, '#3b82f6'], [1, '#10b981']] } },
        axisTick: { show: false },
        splitLine: { length: 8, lineStyle: { width: 2, color: '#475569' } },
        axisLabel: { color: '#94a3b8', fontSize: 10, distance: 20 },
        pointer: { show: true, length: '60%', width: 4, itemStyle: { color: '#1e293b' } },
        detail: { formatter: '{value}%', fontSize: 18, fontWeight: 700, color: '#1e293b', offsetCenter: [0, '60%'] },
        data: [{ value: pct, name: 'Utilization' }],
        animationDuration: 1200, animationEasing: 'cubicOut',
      }],
    };
  });

  readonly lineChartOpts = computed<Record<string, unknown>>(() => {
    const rows = this.shelfRows();
    const months: string[] = [];
    const counts: number[] = [];
    const now = new Date();

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthLabel = d.toLocaleString('en-US', { month: 'short' });
      months.push(monthLabel);

      const count = rows.filter((r) => {
        const rawDate = r.raw.createdAt || (r.raw as any).createdDate || (r.raw as any).date;
        const created = rawDate ? new Date(rawDate) : (i === 0 ? d : null);
        if (!created || isNaN(created.getTime())) return false;
        return created.getMonth() === d.getMonth() && created.getFullYear() === d.getFullYear();
      }).length;

      counts.push(count);
    }

    return {
      tooltip: { trigger: 'axis', formatter: '{b}: {c} shelves created' },
      grid: { left: '3%', right: '4%', bottom: '12%', top: '8%', containLabel: true },
      xAxis: {
        type: 'category',
        data: months,
        axisLabel: { color: '#94a3b8', fontWeight: 600 },
        axisLine: { show: false },
        axisTick: { show: false }
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        axisLabel: { color: '#94a3b8' },
        splitLine: { lineStyle: { color: 'rgba(148,163,184,0.12)' } }
      },
      series: [{
        type: 'line',
        data: counts,
        smooth: true,
        lineStyle: { width: 3, color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [{ offset: 0, color: '#6366f1' }, { offset: 1, color: '#8b5cf6' }]) },
        areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: 'rgba(99,102,241,0.3)' }, { offset: 1, color: 'rgba(99,102,241,0.02)' }]) },
        symbol: 'circle',
        symbolSize: 8,
        itemStyle: { color: '#6366f1' },
        animationDuration: 1000,
        animationEasing: 'cubicOut',
      }],
    };
  });

  readonly categoryPieOpts = computed<Record<string, unknown>>(() => {
    const map = this.categoryBreakdown();
    const entries = Object.entries(map);
    const palette = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#f97316', '#84cc16'];
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      series: [{
        type: 'pie', radius: ['45%', '70%'],
        label: { show: true, position: 'outside', formatter: '{b}', color: '#94a3b8', fontSize: 11, fontWeight: 600 },
        emphasis: { itemStyle: { shadowBlur: 10, shadowColor: 'rgba(0,0,0,0.2)' } },
        data: entries.map(([name, count], i) => ({
          name, value: count,
          itemStyle: { color: palette[i % palette.length] },
        })),
        animationDuration: 800, animationEasing: 'cubicOut',
      }],
    };
  });

  filteredRows = computed(() => {
    const q = this.searchTerm().toLowerCase().trim();
    const aisle = this.aisleFilter();
    return this.shelfRows().filter((r) => {
      const hay = `${r.code} ${r.location} ${r.category}`.toLowerCase();
      const matchQ = !q || hay.includes(q);
      const matchAisle =
        aisle === 'All Aisles' ||
        (r.raw.aisle && r.raw.aisle.includes(aisle.replace('All Aisles', ''))) ||
        r.location.toUpperCase().includes(aisle.toUpperCase());
      return matchQ && matchAisle;
    });
  });

  ngOnInit(): void {
    this.loadWarehouses();
  }

  loadWarehouses(): void {
    this.loadingWarehouses.set(true);
    this.error.set(null);
    this.warehousesService.getAll().subscribe({
      next: (res) => {
        this.loadingWarehouses.set(false);
        const list = Array.isArray(res.data) ? res.data : [];
        if (list.length) {
          this.warehouses.set(list);
          if (!this.selectedWarehouseId()) {
            this.selectedWarehouseId.set(list[0].id);
          }
          this.reloadAll();
        } else {
          this.error.set(
            res.success === false ? res.message || 'Could not load warehouses.' : 'No warehouses found.',
          );
        }
      },
      error: (err) => {
        this.loadingWarehouses.set(false);
        this.error.set(this.errMsg(err, 'Failed to load warehouses.'));
      },
    });
  }

  onWarehouseChange(id: string): void {
    this.selectedWarehouseId.set(id || '');
    this.reloadAll();
  }

  onAisleChange(value: string): void {
    this.aisleFilter.set(value);
  }

  onSearchChange(value: string): void {
    this.searchTerm.set(value);
  }

  reloadAll(): void {
    const wid = this.selectedWarehouseId();
    if (!wid) {
      this.shelfRows.set([]);
      return;
    }
    this.loadShelvesAndStock(wid);
  }

  private loadShelvesAndStock(warehouseId: string): void {
    this.loading.set(true);
    this.error.set(null);
    this.shelvesService.getAll({ warehouseId }).subscribe({
      next: (res) => {
        const dtoList = Array.isArray(res.data) ? res.data : [];
        if (res.success === false && dtoList.length === 0) {
          this.loading.set(false);
          this.error.set(res.message || 'Could not load shelves.');
          return;
        }
        const rows = dtoList.map((d) => this.toRow(d));
        this.shelfRows.set(rows);
        this.inventoryService.getStockOverview({ warehouseId, pageSize: 200 }).subscribe({
          next: (inv) => {
            const distinctItemsMap: Record<string, Set<string>> = {};
            const totalQtyMap: Record<string, number> = {};

            if (inv.success !== false && Array.isArray(inv.data)) {
              for (const line of inv.data as any[]) {
                const sid = line.shelfId || line.shelfLocationId;
                if (!sid) continue;

                if (!distinctItemsMap[sid]) {
                  distinctItemsMap[sid] = new Set<string>();
                }
                const itemId = line.itemId || line.sku || line.id;
                if (itemId) {
                  distinctItemsMap[sid].add(itemId);
                }

                const qty = Number(line.currentQuantity ?? line.currentStock ?? line.quantity ?? 0);
                totalQtyMap[sid] = (totalQtyMap[sid] ?? 0) + qty;
              }
            }

            this.qtyByShelfId.set(totalQtyMap);

            this.shelfRows.update((list) => {
              const updatedList = list.map((r) => {
                const rawAny = r.raw as any;
                const distinctCount = distinctItemsMap[r.id] !== undefined
                  ? distinctItemsMap[r.id].size
                  : (rawAny.itemCount ?? 0);

                const totalUnits = totalQtyMap[r.id] !== undefined
                  ? totalQtyMap[r.id]
                  : (rawAny.totalQuantity ?? distinctCount);

                const cap = Number(r.raw.capacity) > 0 ? Number(r.raw.capacity) : 100;
                const occupancy = totalUnits > 0 ? Math.min(100, Math.max(1, Math.round((totalUnits / cap) * 100))) : 0;

                return {
                  ...r,
                  items: distinctCount,
                  occupancy
                };
              });

              const savedOrderJson = localStorage.getItem(`shelf_layout_${warehouseId}`);
              if (savedOrderJson) {
                try {
                  const savedIds: string[] = JSON.parse(savedOrderJson);
                  updatedList.sort((a, b) => {
                    const idxA = savedIds.indexOf(a.id);
                    const idxB = savedIds.indexOf(b.id);
                    if (idxA === -1 && idxB === -1) return 0;
                    if (idxA === -1) return 1;
                    if (idxB === -1) return -1;
                    return idxA - idxB;
                  });
                } catch { }
              }

              return updatedList;
            });
            this.loading.set(false);
          },
          error: () => {
            this.loading.set(false);
          },
        });
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(this.errMsg(err, 'Failed to load shelves.'));
      },
    });
  }

  private toRow(d: any): ShelfRow {
    const parts = [d.aisle, d.rack, d.shelfNumber, d.section, d.level, d.position].filter(Boolean).join(' · ');
    const location = [d.warehouseName, parts || d.description || d.fullAddress || '—'].filter(Boolean).join(' — ');

    const items = Number(d.itemCount ?? d.totalQuantity ?? d.currentQuantity ?? 0);
    const cap = Number(d.capacity) > 0 ? Number(d.capacity) : 100;
    const occupancy = items > 0 ? Math.min(100, Math.max(1, Math.round((items / cap) * 100))) : 0;

    d.capacity = cap;
    d.itemCount = items;

    return {
      id: d.id,
      code: d.fullAddress || d.shelfCode || d.shelfName || d.id,
      location,
      items,
      value: items * 1500,
      occupancy,
      category: d.zone || d.binType || d.description?.slice(0, 40) || 'General',
      isActive: d.isActive !== false,
      raw: d,
    };
  }

  openAddShelfModal(): void {
    if (this.isStorekeeperMode()) {
      this.error.set('Adding shelves is forbidden in the Storekeeper workspace.');
      return;
    }
    if (!this.selectedWarehouseId()) {
      this.error.set('Select a warehouse first (load warehouses from the server).');
      return;
    }
    this.editingShelfId.set(null);
    this.addForm = {
      shelfCode: '',
      shelfName: '',
      aisle: '',
      section: '',
      level: '',
      position: '',
      capacity: 500,
      description: '',
      isActive: true,
    };
    this.error.set(null);
    this.showAddShelfModal.set(true);
  }

  closeAddShelfModal(): void {
    this.showAddShelfModal.set(false);
    this.editingShelfId.set(null);
  }

  createShelf(): void {
    const editId = this.editingShelfId();
    if (!editId && this.isStorekeeperMode()) {
      this.error.set('Adding shelves is forbidden in the Storekeeper workspace.');
      return;
    }
    const wid = this.selectedWarehouseId();
    const code = this.addForm.shelfCode.trim();
    if (!wid) {
      alert('Warehouse is required. Please select a warehouse.');
      return;
    }
    if (!code) {
      alert('Shelf code is required (e.g. A-01-R-01-S-01).');
      return;
    }

    const parts = code.split('-');
    const aisle = (this.addForm.aisle.trim() || parts[0] || 'A1');
    const rack = (this.addForm.section.trim() || parts[1] || 'R1');
    const shelfNumber = (this.addForm.level.trim() || parts[2] || parts[parts.length - 1] || '01');

    const capacity = Number(this.addForm.capacity) > 0 ? Number(this.addForm.capacity) : 100;
    const zone = this.addForm.position.trim() || 'General';
    const binType = this.addForm.shelfName.trim() || 'Standard';

    this.saving.set(true);
    this.error.set(null);

    if (editId) {
      const updatePayload = {
        id: editId,
        aisle,
        rack,
        shelfNumber,
        zone,
        binType,
        capacity,
        isActive: this.addForm.isActive,
      };

      this.shelvesService.update(updatePayload).subscribe({
        next: (res: any) => {
          this.saving.set(false);
          if (res && res.success !== false) {
            this.closeAddShelfModal();
            this.reloadAll();
          } else {
            alert('Failed to update shelf: ' + (res?.message || 'Server returned an error.'));
          }
        },
        error: (err: any) => {
          this.saving.set(false);
          const errMsg = err?.error?.message || err?.message || 'Failed to update shelf location.';
          alert(errMsg);
        },
      });
      return;
    }

    const payload = {
      warehouseId: wid,
      aisle,
      rack,
      shelfNumber,
      zone,
      binType,
      capacity,
    };

    this.shelvesService.create(payload).subscribe({
      next: (res: any) => {
        this.saving.set(false);
        if (res && res.success !== false) {
          this.closeAddShelfModal();
          this.reloadAll();
        } else {
          alert('Failed to create shelf: ' + (res?.message || 'Server returned an error.'));
        }
      },
      error: (err: any) => {
        this.saving.set(false);
        console.error('Create shelf failed:', err);
        const errMsg = err?.error?.message || err?.message || 'Failed to create shelf. Ensure the shelf code is unique.';
        alert(errMsg);
      },
    });
  }

  openShelfDetailsModal(shelf: ShelfRow): void {
    this.selectedShelf.set(shelf);
    this.showShelfDetailsModal.set(true);
  }

  closeShelfDetailsModal(): void {
    this.showShelfDetailsModal.set(false);
    this.selectedShelf.set(null);
  }

  openRearrangeModal(): void {
    this.rearrangedList.set([...this.shelfRows()]);
    this.showRearrangeModal.set(true);
  }

  closeRearrangeModal(): void {
    this.showRearrangeModal.set(false);
  }

  openMoveItemsModal(): void {
    const shelves = this.shelfRows();
    const firstWithItems = shelves.find(s => s.items > 0) || shelves[0];
    if (firstWithItems) {
      this.sourceShelfId.set(firstWithItems.id);
      this.onSourceShelfChange(firstWithItems.id);
    }
    const target = shelves.find(s => s.id !== firstWithItems?.id);
    if (target) {
      this.targetShelfId.set(target.id);
    }
    this.showMoveItemsModal.set(true);
  }
  closeMoveItemsModal(): void {
    this.showMoveItemsModal.set(false);
    this.sourceShelfItems.set([]);
    this.selectedItemToMove.set(null);
  }
  onSourceShelfChange(shelfId: string): void {
    this.sourceShelfId.set(shelfId);
    this.selectedItemToMove.set(null);
    if (!shelfId) {
      this.sourceShelfItems.set([]);
      return;
    }
    this.inventoryService.getStockByShelf(shelfId).subscribe({
      next: (res) => {
        const items = Array.isArray(res.data) ? res.data : [];
        this.sourceShelfItems.set(items);
        if (items.length > 0) {
          this.selectItemToMove(items[0]);
        }
      },
      error: () => this.sourceShelfItems.set([]),
    });
  }

  selectItemToMove(item: any): void {
    this.selectedItemToMove.set(item);
    const stock = Number(item?.currentQuantity ?? item?.currentStock ?? 0);
    this.moveQuantity.set(stock > 0 ? 1 : 0);
  }

  viewShelf(shelf: ShelfRow): void {
    this.openShelfDetailsModal(shelf);
  }

  editShelf(shelf: ShelfRow): void {
    const raw = shelf.raw as any;
    this.editingShelfId.set(shelf.id);
    this.addForm = {
      shelfCode: shelf.code || '',
      shelfName: raw?.binType || raw?.shelfName || '',
      aisle: raw?.aisle || '',
      section: raw?.rack || raw?.section || '',
      level: raw?.shelfNumber || raw?.level || '',
      position: raw?.zone || raw?.position || '',
      capacity: Number(raw?.capacity) || 100,
      description: raw?.description || '',
      isActive: shelf.isActive,
    };
    this.error.set(null);
    this.showAddShelfModal.set(true);
  }

  viewItems(_shelf: ShelfRow): void {
    /* Navigate or open stock-by-shelf when route exists */
  }

  printShelf(_shelf: ShelfRow): void {
    window.print();
  }

  deleteShelf(shelf: ShelfRow): void {
    if (!confirm(`Delete shelf "${shelf.code}"? This cannot be undone.`)) return;
    this.shelvesService.delete(shelf.id).subscribe({
      next: (res) => {
        if (res.success !== false) {
          this.reloadAll();
        } else {
          this.error.set(res.message || 'Delete failed.');
        }
      },
      error: (err) => this.error.set(this.errMsg(err, 'Delete failed.')),
    });
  }

  applyRearrangeSort(option: 'category' | 'frequency' | 'reset'): void {
    this.rearrangeOption.set(option);
    this.previewNotice.set(null);
  }

  moveShelfInPreview(index: number, direction: 'up' | 'down'): void {
    const list = [...this.rearrangedList()];
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;

    const [moved] = list.splice(index, 1);
    list.splice(targetIdx, 0, moved);
    this.rearrangedList.set([...list]);
    this.previewNotice.set('Shelf manually moved in preview.');
  }

  previewChanges(): void {
    const option = this.rearrangeOption();
    const list = [...this.shelfRows()];

    if (option === 'category') {
      list.sort((a, b) => {
        const catCompare = (a.category || '').localeCompare(b.category || '');
        if (catCompare !== 0) return catCompare;
        return b.occupancy - a.occupancy;
      });
      this.previewNotice.set('Previewing layout grouped by Category.');
    } else if (option === 'frequency') {
      list.sort((a, b) => (b.occupancy - a.occupancy) || (b.items - a.items));
      this.previewNotice.set('Previewing layout sorted by Frequency (busiest shelves first).');
    } else if (option === 'reset') {
      list.sort((a, b) => a.code.localeCompare(b.code));
      this.previewNotice.set('Previewing layout reset to Code Order.');
    }

    this.rearrangedList.set([...list]);
  }

  rearrangeShelves(): void {
    const updated = [...this.rearrangedList()];
    this.shelfRows.set(updated);
    const wid = this.selectedWarehouseId();
    if (wid) {
      if (this.rearrangeOption() === 'reset') {
        localStorage.removeItem(`shelf_layout_${wid}`);
      } else {
        const orderIds = updated.map((s) => s.id);
        localStorage.setItem(`shelf_layout_${wid}`, JSON.stringify(orderIds));
      }
    }
    this.closeRearrangeModal();
  }

  moveItems(): void {
    const item = this.selectedItemToMove();
    const sourceId = this.sourceShelfId();
    const targetId = this.targetShelfId();
    const qty = Number(this.moveQuantity());
    const available = Number(item?.currentQuantity ?? item?.currentStock ?? 0);

    if (!item || !sourceId || !targetId || qty <= 0) {
      alert('Please select a valid item, destination shelf, and quantity.');
      return;
    }
    if (sourceId === targetId) {
      alert('Destination shelf must be different from source shelf.');
      return;
    }
    if (qty > available) {
      alert(`Cannot move ${qty} items. Only ${available} available on this shelf.`);
      return;
    }

    this.moveInProgress.set(true);

    this.inventoryService.adjustStock({
      inventoryId: item.id,
      itemId: item.itemId,
      shelfId: sourceId,
      adjustmentType: 'decrease',
      quantity: qty,
      reason: `Moved ${qty} to shelf ${targetId}`,
    }).subscribe({
      next: () => {
        this.inventoryService.adjustStock({
          itemId: item.itemId,
          shelfId: targetId,
          adjustmentType: 'increase',
          quantity: qty,
          reason: `Moved ${qty} from shelf ${sourceId}`,
        }).subscribe({
          next: () => {
            this.moveInProgress.set(false);
            this.closeMoveItemsModal();
            this.reloadAll();
          },
          error: (err) => {
            this.moveInProgress.set(false);
            alert('Moved from source, but failed to deposit into destination shelf: ' + (err?.error?.message || err?.message || ''));
            this.reloadAll();
          }
        });
      },
      error: (err) => {
        this.moveInProgress.set(false);
        alert('Failed to move item: ' + (err?.error?.message || err?.message || 'Unknown error'));
      }
    });
  }

  async viewShelfQr(shelf: ShelfRow): Promise<void> {
    const raw = shelf.raw as any;
    const payload = String(raw?.qrCodeValue || `QR-${shelf.code || shelf.id}`);
    const decoded = this.qrCodeService.decodePayload(payload);
    const dataUrl = await this.qrCodeService.toDataUrl(payload, 200);
    this.qrModalInfo.set({
      title: `Shelf ${shelf.code}`,
      subtitle: shelf.location,
      payload,
      dataUrl,
      decoded,
    });
  }

  async downloadShelfQr(): Promise<void> {
    const info = this.qrModalInfo();
    if (!info) return;
    await this.qrCodeService.download(info.payload, info.title.replace(/\s+/g, '_'));
  }

  async onShelfQrScanned(code: string): Promise<void> {
    this.showQrScanner.set(false);
    const cleaned = (code || '').trim();
    if (!cleaned) return;
    const needle = cleaned.toLowerCase();
    const matched = this.shelfRows().find((r) => {
      const qr = String((r.raw as any)?.qrCodeValue || '').toLowerCase();
      return (
        (qr && qr === needle) ||
        r.code.toLowerCase() === needle ||
        r.id.toLowerCase() === needle ||
        r.location.toLowerCase().includes(needle)
      );
    });
    if (matched) {
      this.openShelfDetailsModal(matched);
      return;
    }
    const decoded = this.qrCodeService.decodePayload(cleaned);
    const dataUrl = await this.qrCodeService.toDataUrl(cleaned, 200);
    this.qrModalInfo.set({
      title: 'Decoded QR / Barcode',
      subtitle: 'No shelf in the current warehouse matched this code:',
      payload: cleaned,
      dataUrl,
      decoded,
    });
  }

  async printQRCodes(): Promise<void> {
    const rows = this.filteredRows();
    if (!rows.length) {
      this.error.set('No shelves available to print QR codes.');
      return;
    }

    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) {
      this.error.set('Pop-up blocked. Please allow pop-ups to print shelf QR codes.');
      return;
    }

    const warehouseTitle = this.escapeHtml(this.selectedWarehouseLabel());
    const rendered = await Promise.all(
      rows.map(async (shelf) => {
        const raw = shelf.raw as any;
        const qrData = String(raw?.qrCodeValue || shelf.code || shelf.id);
        const qrUrl = await this.qrCodeService.toDataUrl(qrData, 160);
        return { shelf, raw, qrUrl };
      }),
    );

    const cardsHtml = rendered
      .map(({ shelf, raw, qrUrl }) => `
          <div class="qr-card">
            <img src="${qrUrl}" alt="QR ${this.escapeHtml(shelf.code)}" width="140" height="140" />
            <div class="qr-code">${this.escapeHtml(shelf.code)}</div>
            <div class="qr-loc">${this.escapeHtml(shelf.location)}</div>
            <div class="qr-meta">${this.escapeHtml(shelf.isActive ? 'Active' : 'Inactive')} • Cap: ${raw?.capacity ?? '—'}</div>
          </div>
        `)
      .join('');

    win.document.open();
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Shelf QR Codes - ${warehouseTitle}</title>
  <style>
    body { font-family: Inter, Arial, sans-serif; margin: 24px; color: #0f172a; }
    .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; border-bottom: 1px solid #cbd5e1; padding-bottom: 10px; }
    .header h2 { margin: 0; font-size: 18px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
    .qr-card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; text-align: center; page-break-inside: avoid; }
    .qr-card img { display: block; margin: 0 auto 8px; }
    .qr-code { font-weight: 700; font-size: 14px; margin-bottom: 4px; }
    .qr-loc { font-size: 11px; color: #475569; margin-bottom: 4px; }
    .qr-meta { font-size: 11px; color: #64748b; }
    @media print { .no-print { display: none; } body { margin: 10px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h2>${warehouseTitle} — Shelf QR Codes</h2>
      <small>Total labels: ${rows.length}</small>
    </div>
    <button class="no-print" onclick="window.print()">Print Now</button>
  </div>
  <div class="grid">${cardsHtml}</div>
  <script>
    window.addEventListener('load', () => {
      setTimeout(() => window.print(), 350);
    });
  </script>
</body>
</html>`);
    win.document.close();
  }

  exportList(): void {
    const rows = this.filteredRows();
    if (!rows.length) {
      this.error.set('No shelves available to export.');
      return;
    }

    const escapeCsv = (val: unknown): string => {
      const s = String(val ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const headers = ['Shelf Code', 'Location', 'Category', 'Items', 'Units', 'Capacity', 'Occupancy (%)', 'Status'];
    const lines = [
      headers.map(escapeCsv).join(','),
      ...rows.map((r) =>
        [
          r.code,
          r.location,
          r.category || '—',
          r.items,
          this.qtyByShelfId()[r.id] || r.items,
          r.raw.capacity ?? '',
          r.occupancy,
          r.isActive ? 'Active' : 'Inactive',
        ]
          .map(escapeCsv)
          .join(','),
      ),
    ];

    const csv = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = this.selectedWarehouseLabel()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    a.href = url;
    a.download = `shelf-list-${safeName || 'warehouse'}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  private escapeHtml(value: string): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  getOccupancyBar(occupancy: number): string {
    const n = Math.max(0, Math.min(100, Math.round(occupancy)));
    const filled = Math.max(0, Math.min(8, Math.round(n / 12.5)));
    return '█'.repeat(filled) + '░'.repeat(8 - filled);
  }

  getOccupancyColor(occupancy: number): string {
    if (occupancy >= 50) return 'green';
    if (occupancy >= 10) return 'yellow';
    return 'red';
  }

  private errMsg(err: unknown, fallback: string): string {
    if (err && typeof err === 'object' && 'error' in err) {
      const e = err as { error?: { message?: string } | string; status?: number; statusText?: string };
      let m = fallback;
      const b = e.error;
      if (b && typeof b === 'object' && 'message' in b && typeof (b as { message: string }).message === 'string') {
        m = (b as { message: string }).message;
      } else if (typeof b === 'string') m = b;
      if (e.status) m = `[${e.status}] ${m}`;
      return m;
    }
    return fallback;
  }
}
