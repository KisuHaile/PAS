import { ChangeDetectionStrategy, Component, computed, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { WarehousesService, WarehouseDto } from '../../../../core/services/warehouses.service';
import { ShelvesService, ShelfLocationDto } from '../../../../core/services/shelves.service';
import { AuthService } from '../../../../core/services/auth.service';

import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, PieChart } from 'echarts/charts';
import {
  TooltipComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
  BarChart,
  PieChart,
  TooltipComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  CanvasRenderer,
]);

interface Shelf {
  aisle: string;
  rack: string;
  items: number;
  value: number;
  occupancy: number;
  status: string;
  lastUpdated: string;
}

@Component({
  selector: 'app-warehouse-view',
  standalone: true,
  imports: [CommonModule, FormsModule, NgxEchartsDirective],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './warehouse-view.component.html',
  styleUrls: ['./warehouse-view.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WarehouseViewComponent implements OnInit {
  readonly Math = Math;
  readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly shelvesService = inject(ShelvesService);

  readonly isStorekeeperMode = computed(() => {
    if (this.router.url.startsWith('/storekeeper')) return true;
    const roles = (this.authService.getCurrentUser()?.roles ?? []).map((r) =>
      r.toLowerCase().replace(/[^a-z]/g, ''),
    );
    return roles.includes('storekeeper') && !roles.includes('admin') && !roles.includes('manager');
  });

  warehousesList = signal<any[]>([]);
  selectedWarehouseId = signal<string>('');
  selectedWarehouse = signal<any | null>(null);

  viewMode = signal('grid');
  shelves = signal<Shelf[]>([]);

  showWarehouseDetailsModal = signal(false);
  loading = signal(false);

  ngOnInit(): void {
    this.loadWarehouses();
  }

  loadWarehouses(): void {
    this.loading.set(true);
    this.warehousesService.getAll().subscribe({
      next: (res: any) => {
        const list = Array.isArray(res?.data) ? res.data : [];
        this.warehousesList.set(list);

        if (list.length > 0) {
          const first = list[0];
          this.selectedWarehouseId.set(first.id);
          this.selectedWarehouse.set(first);
          this.loadShelvesForWarehouse(first.id);
        } else {
          this.loading.set(false);
          this.shelves.set([]);
        }
      },
      error: (err) => {
        console.error('Failed to load warehouses', err);
        this.loading.set(false);
      }
    });
  }

  loadShelvesForWarehouse(warehouseId: string): void {
    if (!warehouseId) {
      this.shelves.set([]);
      this.loading.set(false);
      return;
    }

    this.loading.set(true);
    this.shelvesService.getAll({ warehouseId, pageSize: 200 }).subscribe({
      next: (res: any) => {
        this.loading.set(false);
        const raw = res?.data;
        const list: any[] = Array.isArray(raw)
          ? raw
          : Array.isArray(raw?.items)
            ? raw.items
            : [];

        const mapped: Shelf[] = list.map((s: any) => {
          const items = Number(s.itemCount ?? s.items ?? 0);
          const totalQty = Number(s.totalQuantity ?? s.currentQuantity ?? items);
          const effectiveQty = totalQty > 0 ? totalQty : items;

          // Use shelf capacity if defined and > 0, otherwise default to 100 or max
          const cap = Number(s.capacity) > 0 ? Number(s.capacity) : 100;

          // If there are items/quantity, ensure at least 1% is displayed so it doesn't show 0%
          let occ = 0;
          if (effectiveQty > 0) {
            const rawPct = (effectiveQty / cap) * 100;
            occ = Math.min(100, Math.max(1, Math.round(rawPct)));
          }

          let statusIcon = '🟢';
          if (occ >= 85) statusIcon = '🔴';
          else if (occ >= 50) statusIcon = '🟡';
          else if (effectiveQty === 0) statusIcon = '⚪';

          const parts = (s.fullAddress || s.shelfCode || '').split('-');
          const aisle = s.aisle || parts[0] || 'A1';
          const rack = s.rack || parts[1] || 'R1';

          return {
            id: s.id,
            aisle: aisle,
            rack: rack,
            items: items > 0 ? items : effectiveQty,
            value: Number(s.totalValue ?? 0),
            occupancy: occ,
            status: statusIcon,
            lastUpdated: s.updatedAt ? new Date(s.updatedAt).toLocaleDateString() : 'Active',
          };
        });

        this.shelves.set(mapped);
      },
      error: (err) => {
        console.error('[WarehouseView] Failed to load shelves:', err);
        this.shelves.set([]);
        this.loading.set(false);
      }
    });
  }

  totalItems = computed(() => this.shelves().reduce((sum, s) => sum + s.items, 0));
  totalShelves = computed(() => this.shelves().length);
  totalValue = computed(() => this.shelves().reduce((sum, s) => sum + s.value, 0));
  occupancyRate = computed(() => {
    const shelves = this.shelves();
    if (shelves.length === 0) return 0;
    return Math.round(shelves.reduce((sum, s) => sum + s.occupancy, 0) / shelves.length);
  });
  utilizationRate = computed(() => {
    const shelves = this.shelves();
    if (shelves.length === 0) return 0;
    const active = shelves.filter(s => s.occupancy >= 60).length;
    return Math.round((active / shelves.length) * 100);
  });
  filteredShelves = computed(() => this.shelves());

  aisles = computed(() => {
    const set = new Set(this.shelves().map(s => s.aisle));
    return [...set].sort();
  });

  getShelvesByAisle(aisle: string): Shelf[] {
    return this.shelves().filter(s => s.aisle === aisle);
  }

  readonly chartOption = computed(() => {
    const shelves = this.shelves();
    const aisleList = [...new Set(shelves.map(s => s.aisle))].sort();
    const occupancyData = aisleList.map(aisle => {
      const filtered = shelves.filter(s => s.aisle === aisle);
      return Math.round(filtered.reduce((sum, s) => sum + s.occupancy, 0) / filtered.length);
    });
    const itemsData = aisleList.map(aisle => {
      const filtered = shelves.filter(s => s.aisle === aisle);
      return filtered.reduce((sum, s) => sum + s.items, 0);
    });

    return {
      tooltip: { trigger: 'axis' as const },
      legend: {
        data: ['Avg Occupancy %', 'Total Items'],
        bottom: 0,
        textStyle: { color: '#94a3b8' },
      },
      grid: { left: '10%', right: '10%', top: '15%', bottom: '25%' },
      xAxis: {
        type: 'category' as const,
        data: aisleList,
        axisLabel: { color: '#94a3b8', fontWeight: 600 },
        axisLine: { lineStyle: { color: 'rgba(148,163,184,0.2)' } },
      },
      yAxis: [
        {
          type: 'value' as const,
          name: 'Occupancy %',
          nameTextStyle: { color: '#94a3b8', fontSize: 11 },
          axisLabel: { color: '#94a3b8' },
          splitLine: { lineStyle: { color: 'rgba(148,163,184,0.12)' } },
        },
        {
          type: 'value' as const,
          name: 'Items',
          nameTextStyle: { color: '#94a3b8', fontSize: 11 },
          axisLabel: { color: '#94a3b8' },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: 'Avg Occupancy %',
          type: 'bar',
          data: occupancyData,
          barWidth: '35%',
          itemStyle: {
            borderRadius: [6, 6, 0, 0],
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: '#3b82f6' },
              { offset: 1, color: '#8b5cf6' },
            ]) as any,
          },
        },
        {
          name: 'Total Items',
          type: 'bar',
          yAxisIndex: 1,
          data: itemsData,
          barWidth: '35%',
          itemStyle: {
            borderRadius: [6, 6, 0, 0],
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: '#10b981' },
              { offset: 1, color: '#059669' },
            ]) as any,
          },
        },
      ],
    };
  });

  onWarehouseChange(warehouseId: string): void {
    this.selectedWarehouseId.set(warehouseId);
    const found = this.warehousesList().find(w => w.id === warehouseId);
    this.selectedWarehouse.set(found || null);
    this.loadShelvesForWarehouse(warehouseId);
  }

  setViewMode(mode: string): void {
    this.viewMode.set(mode);
  }

  openWarehouseDetailsModal(): void {
    this.showWarehouseDetailsModal.set(true);
  }

  closeWarehouseDetailsModal(): void {
    this.showWarehouseDetailsModal.set(false);
  }

  viewShelf(shelf: Shelf): void {
    this.router.navigate(['/storekeeper/warehouse/shelves'], { queryParams: { aisle: shelf.aisle, rack: shelf.rack } });
  }

  editShelf(shelf: Shelf): void {
    this.router.navigate(['/storekeeper/warehouse/shelves'], { queryParams: { aisle: shelf.aisle, rack: shelf.rack, edit: 'true' } });
  }

  viewItems(shelf: Shelf): void {
    this.router.navigate(['/storekeeper/inventory'], { queryParams: { shelf: `${shelf.aisle}-${shelf.rack}`, warehouse: this.selectedWarehouse() } });
  }

  printShelf(shelf: Shelf): void {
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.write(`<div style="font-family: Arial; padding: 20px;"><h2>Shelf ${shelf.aisle}-${shelf.rack}</h2><p>Items: ${shelf.items}</p><p>Value: $${shelf.value.toLocaleString()}</p><p>Occupancy: ${shelf.occupancy}%</p><p>Status: ${shelf.status}</p><p>Last Updated: ${shelf.lastUpdated}</p></div>`);
    win.document.close();
    win.print();
  }

  addShelf(): void {
    if (this.isStorekeeperMode()) return;
    this.router.navigate(['/storekeeper/warehouse/shelves'], { queryParams: { add: 'true' } });
  }

  rearrangeShelves(): void {
    this.router.navigate(['/storekeeper/warehouse/shelves']);
  }

  exportData(): void {
    const rows = this.shelves();
    const headers = ['Aisle', 'Rack', 'Items', 'Value', 'Occupancy %', 'Status', 'Last Updated'];
    const csv = [
      headers.join(','),
      ...rows.map((r) => [r.aisle, r.rack, String(r.items), String(r.value), String(r.occupancy), r.status === '\uD83D\uDFE2' ? 'Active' : r.status === '\uD83D\uDFE1' ? 'Warning' : 'Critical', r.lastUpdated].map((v) => `"${v.replace(/"/g, '""')}"`).join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `warehouse-${this.selectedWarehouse().replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  printLayout(): void {
    window.print();
  }

  scanQRCode(): void {
    this.router.navigate(['/storekeeper/warehouse/scanner']);
  }

  getOccupancyBar(occupancy: number): string {
    const filled = Math.floor(occupancy / 10);
    return '\u2588'.repeat(filled) + '\u2591'.repeat(8 - filled);
  }

  getOccupancyColor(occupancy: number): string {
    if (occupancy >= 70) return 'green';
    if (occupancy >= 30) return 'yellow';
    return 'red';
  }
}
