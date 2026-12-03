import { ChangeDetectionStrategy, Component, inject, OnInit, PLATFORM_ID, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Router } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { DashboardService, DashboardStatistics } from '../../../../core/services/dashboard.service';
import { ReportsService, InventoryValuationReportDto } from '../../../../core/services/reports.service';
import { ReceivingNotesService } from '../../../../core/services/receiving-notes.service';
import { CrossRoleService, FlowRequest, FlowSIV } from '../../../../core/services/cross-role.service';

import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent, TitleComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([LineChart, PieChart, BarChart, TooltipComponent, GridComponent, LegendComponent, TitleComponent, CanvasRenderer]);

type GRNStatus = 'Pending' | 'Received' | 'Rejected';
type Priority = 'Urgent' | 'Medium' | 'Normal';

interface KPICard {
  readonly title: string;
  readonly value: string;
  readonly secondary: string;
  readonly trend: string;
  readonly color: string;
  readonly icon: string;
  readonly route: string;
}

interface StockCategory {
  readonly name: string;
  readonly percentage: number;
  readonly units: number;
  readonly color: string;
}

interface PendingIssue {
  readonly id: string;
  readonly priority: Priority;
  readonly item: string;
  readonly quantity: number;
  readonly waitTime: string;
}

interface PendingReceiving {
  readonly id: string;
  readonly grnNo: string;
  readonly supplier: string;
  readonly items: string;
  readonly receivedTime: string;
}

interface RecentIssue {
  readonly sivNo: string;
  readonly item: string;
  readonly quantity: number;
  readonly department: string;
  readonly time: string;
}

interface RecentReceiving {
  readonly grnNo: string;
  readonly item: string;
  readonly quantity: number;
  readonly supplier: string;
  readonly time: string;
}

interface GRN {
  readonly id: number | string;
  readonly grnNo: string;
  readonly supplier: string;
  readonly items: string;
  readonly date: string;
  readonly status: GRNStatus;
}

interface MovementTrend {
  readonly label: string;
  readonly value: number;
}

@Component({
  selector: 'app-storekeeper-dashboard',
  standalone: true,
  imports: [NgxEchartsDirective],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './storekeeper-dashboard.component.html',
  styleUrl: './storekeeper-dashboard.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StorekeeperDashboardComponent implements OnInit {
  readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly dashboardService = inject(DashboardService);
  private readonly reportsService = inject(ReportsService);
  private readonly receivingNotesService = inject(ReceivingNotesService);
  private readonly crossRoleService = inject(CrossRoleService);

  private readonly palette = ['#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#6366F1', '#14B8A6', '#F97316'];

  readonly isLoading = signal(false);
  readonly statistics = signal<DashboardStatistics | null>(null);
  readonly kpiCards = signal<KPICard[]>([]);

  readonly defaultKPICards: KPICard[] = [
    { title: 'Total Items in Stock', value: '0', secondary: '0 units', trend: '---', color: 'orange', icon: 'bi bi-boxes', route: '/storekeeper/inventory' },
    { title: 'Pending Issues', value: '0', secondary: 'All clear', trend: 'All clear', color: 'red', icon: 'bi bi-arrow-up-circle', route: '/storekeeper/issuing' },
    { title: 'Pending Receivings', value: '0', secondary: 'No items', trend: 'No items', color: 'yellow', icon: 'bi bi-arrow-down-circle', route: '/storekeeper/receiving' },
    { title: 'Low Stock Alerts', value: '0', secondary: 'Stock healthy', trend: 'Stock healthy', color: 'red', icon: 'bi bi-exclamation-triangle', route: '/storekeeper/inventory/low-stock' },
    { title: 'Issued This Week', value: '0', secondary: '0 issued', trend: '---', color: 'green', icon: 'bi bi-check-circle', route: '/storekeeper/reports' },
  ];

  readonly weeklyTrends = signal<MovementTrend[]>([]);
  readonly stockCategories = signal<StockCategory[]>([]);
  readonly pendingIssues = signal<PendingIssue[]>([]);
  readonly pendingReceivings = signal<PendingReceiving[]>([]);
  readonly recentIssues = signal<RecentIssue[]>([]);
  readonly recentReceivings = signal<RecentReceiving[]>([]);
  readonly recentGRNs = signal<GRN[]>([]);

  today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  isScanning = false;
  readonly scannedItem = signal<{ name: string; sku: string; location: string; stock: number }>({
    name: 'No Item Scanned',
    sku: '—',
    location: '—',
    stock: 0,
  });

  ngOnInit(): void {
    this.loadLastScan();
    this.loadDashboardData();
  }

  private loadLastScan(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    try {
      const saved = localStorage.getItem('pas_scanner_recent');
      const recent: any[] = saved ? JSON.parse(saved) : [];
      if (recent.length > 0) {
        const last = recent[0];
        this.scannedItem.set({
          name: last.itemName || 'Inventory Item',
          sku: last.sku || '—',
          location: last.location || 'Main Warehouse',
          stock: Number(last.quantity ?? last.available ?? 0),
        });
      }
    } catch { }
  }

  loadDashboardData(): void {
    this.isLoading.set(true);

    forkJoin({
      stats: this.dashboardService.getStatistics().pipe(
        map((r) => (r.success && r.data ? r.data : null)),
        catchError(() => of(null))
      ),
      valuation: this.reportsService.getInventoryValuation().pipe(
        map((r) => r.data ?? null),
        catchError(() => of(null))
      ),
      receivingNotes: this.receivingNotesService.getAll({ pageSize: 50 }).pipe(
        map((r: any) => {
          const payload = r?.data ?? r;
          return Array.isArray(payload) ? payload : (Array.isArray(payload?.items) ? payload.items : []);
        }),
        catchError(() => of([]))
      ),
      sivs: this.crossRoleService.getAllSIVs().pipe(
        catchError(() => of([] as FlowSIV[]))
      ),
      approvedRequests: this.crossRoleService.getApprovedRequests().pipe(
        catchError(() => of([] as FlowRequest[]))
      ),
    }).subscribe({
      next: ({ stats, valuation, receivingNotes, sivs, approvedRequests }) => {
        const rawNotes: any[] = Array.isArray(receivingNotes)
          ? receivingNotes
          : (Array.isArray((receivingNotes as any)?.items) ? (receivingNotes as any).items : []);
        const rawSivs: FlowSIV[] = Array.isArray(sivs) ? sivs : [];
        const rawRequests: FlowRequest[] = Array.isArray(approvedRequests) ? approvedRequests : [];

        this.updateKPICards(stats, valuation, rawNotes, rawSivs, rawRequests);

        this.recentGRNs.set(
          rawNotes.slice(0, 5).map((n) => ({
            id: n.id,
            grnNo: n.grnNumber || 'GRN-—',
            supplier: n.supplierName || 'Unknown Supplier',
            items: `${n.itemCount ?? n.totalItems ?? 1} item(s) (${n.totalQuantity ?? 0} units)`,
            date: n.receivedDate ? new Date(n.receivedDate).toLocaleDateString() : '—',
            status: this.mapGrnStatus(n.status, n.hasInspection),
          }))
        );

        this.pendingReceivings.set(
          rawNotes
            .filter((n) => {
              if (n.hasInspection === true) return false;
              const s = (n.status || '').toLowerCase();
              if (s.includes('approv') || s.includes('pass') || s.includes('complet')) return false;
              return s.includes('pending') || s.includes('review') || !n.hasInspection;
            })
            .map((n) => ({
              id: String(n.id),
              grnNo: n.grnNumber || 'GRN-—',
              supplier: n.supplierName || 'Unknown Supplier',
              items: `${n.itemCount ?? n.totalItems ?? 1} item(s) (${n.totalQuantity ?? n.quantity ?? 0} units)`,
              receivedTime: n.receivedDate ? new Date(n.receivedDate).toLocaleDateString() : 'Today',
            }))
        );

        this.pendingIssues.set(
          rawRequests.slice(0, 5).map((req) => ({
            id: req.srNumber || req.id,
            priority: this.mapUrgencyToPriority(req.urgency),
            item: `${req.totalItems || 1} item(s) (${req.purpose || req.requesterName || 'Requisition'})`,
            quantity: req.totalQuantity || 1,
            waitTime: req.requestDate ? new Date(req.requestDate).toLocaleDateString() : `${req.waitingDays || 0}d`,
          }))
        );

        this.recentIssues.set(
          rawSivs.slice(0, 5).map((siv) => ({
            sivNo: siv.sivNumber || 'SIV-—',
            item: siv.items?.[0]?.itemName || 'Stock Item',
            quantity: Array.isArray(siv.items) ? siv.items.reduce((sum, it) => sum + (it.quantity || 0), 0) : 0,
            department: siv.department || 'Warehouse',
            time: siv.issueDate ? new Date(siv.issueDate).toLocaleDateString() : 'Recent',
          }))
        );

        this.recentReceivings.set(
          rawNotes.slice(0, 5).map((n) => ({
            grnNo: n.grnNumber || 'GRN-—',
            item: `${n.itemCount ?? n.totalItems ?? 1} item(s)`,
            quantity: n.totalQuantity ?? n.quantity ?? 0,
            supplier: n.supplierName || 'Unknown Supplier',
            time: n.receivedDate ? new Date(n.receivedDate).toLocaleDateString() : 'Recent',
          }))
        );

        if (valuation?.byCategory && valuation.byCategory.length > 0) {
          this.stockCategories.set(
            valuation.byCategory.map((cat, i) => ({
              name: cat.categoryName || 'Uncategorized',
              percentage: Math.round(cat.percentageOfTotal || 0),
              units: cat.totalQuantity || 0,
              color: this.palette[i % this.palette.length],
            }))
          );
        } else {
          this.stockCategories.set([]);
        }

        if (stats?.stockMovementsByMonth && stats.stockMovementsByMonth.length > 0) {
          this.weeklyTrends.set(
            stats.stockMovementsByMonth.map((m) => ({
              label: m.label,
              value: m.value,
            }))
          );
        } else {
          const currentTotal = valuation?.summary?.totalQuantity ?? stats?.totalStockQuantity ?? 0;
          this.weeklyTrends.set([{ label: 'Current Total Stock', value: currentTotal }]);
        }

      
        this.loadLastScan();

        this.isLoading.set(false);
      },
      error: () => {
        this.kpiCards.set(this.defaultKPICards);
        this.isLoading.set(false);
      },
    });
  }

  updateKPICards(
    stats: DashboardStatistics | null,
    valuation: InventoryValuationReportDto | null,
    notes: any[],
    sivs: FlowSIV[],
    requests: FlowRequest[]
  ): void {
    const totalUnits = valuation?.summary?.totalQuantity ?? stats?.totalStockQuantity ?? 0;
    const inStockSkus = valuation?.summary?.totalItems ?? 0;
    const catalogSkus = stats?.totalItems ?? inStockSkus;
    const pendingIssuesCount = requests.length;
    const pendingReceivingsCount = notes.filter((n) => {
      if (n.hasInspection === true) return false;
      const s = (n.status || '').toLowerCase();
      if (s.includes('approv') || s.includes('pass') || s.includes('complet')) return false;
      return s.includes('pending') || s.includes('review') || !n.hasInspection;
    }).length;
    const lowStockCount = valuation?.summary?.lowStockItems ?? stats?.lowStockItemsCount ?? 0;
    const issuedCount = sivs.length;

    this.kpiCards.set([
      {
        title: 'Total Items in Stock',
        value: totalUnits.toLocaleString(),
        secondary:
          catalogSkus > inStockSkus
            ? `${inStockSkus} in-stock / ${catalogSkus} catalog SKUs`
            : `${inStockSkus} distinct SKUs`,
        trend: 'Live inventory',
        color: 'orange',
        icon: 'bi bi-boxes',
        route: '/storekeeper/inventory',
      },
      {
        title: 'Pending Issues',
        value: pendingIssuesCount.toString(),
        secondary: 'Awaiting fulfillment',
        trend: pendingIssuesCount > 0 ? 'Needs attention' : 'All clear',
        color: 'red',
        icon: 'bi bi-arrow-up-circle',
        route: '/storekeeper/issuing',
      },
      {
        title: 'Pending Receivings',
        value: pendingReceivingsCount.toString(),
        secondary: 'Awaiting inspection',
        trend: pendingReceivingsCount > 0 ? 'Pending' : 'No items',
        color: 'yellow',
        icon: 'bi bi-arrow-down-circle',
        route: '/storekeeper/receiving',
      },
      {
        title: 'Low Stock Alerts',
        value: lowStockCount.toString(),
        secondary: 'Items need reordering',
        trend: lowStockCount > 0 ? 'Action required' : 'Stock healthy',
        color: 'red',
        icon: 'bi bi-exclamation-triangle',
        route: '/storekeeper/inventory/low-stock',
      },
      {
        title: 'Issued This Week',
        value: issuedCount.toString(),
        secondary: 'Vouchers issued',
        trend: '---',
        color: 'green',
        icon: 'bi bi-check-circle',
        route: '/storekeeper/reports',
      },
    ]);
  }

  private mapUrgencyToPriority(urgency?: string): Priority {
    const u = (urgency || '').toLowerCase();
    if (u === 'urgent' || u === 'high') return 'Urgent';
    if (u === 'medium') return 'Medium';
    return 'Normal';
  }

  private mapGrnStatus(status?: string, hasInspection?: boolean): GRNStatus {
    if (hasInspection) return 'Received';
    const s = (status || '').toLowerCase();
    if (s.includes('approv') || s.includes('pass') || s.includes('receiv') || s.includes('complet')) return 'Received';
    if (s.includes('reject') || s.includes('fail')) return 'Rejected';
    return 'Pending';
  }

  get trendChartOpts(): Record<string, unknown> {
    const trends = this.weeklyTrends();
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'cross' } },
      grid: { left: '3%', right: '3%', bottom: '15%', top: '10%', containLabel: true },
      xAxis: {
        type: 'category',
        data: trends.map((w) => w.label),
        axisLabel: { color: '#94a3b8', fontSize: 11 },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: '#94a3b8', fontSize: 11 },
        splitLine: { lineStyle: { color: 'rgba(148,163,184,0.12)', type: 'dashed' } },
      },
      series: [
        {
          name: 'Stock Units',
          type: 'line',
          smooth: true,
          data: trends.map((w) => w.value),
          lineStyle: { width: 3, color: '#6366f1' },
          itemStyle: { color: '#6366f1' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(99,102,241,0.35)' },
              { offset: 1, color: 'rgba(99,102,241,0.02)' },
            ]) as any,
          },
          symbol: 'circle',
          symbolSize: 6,
          animationDuration: 1000,
        },
      ],
    };
  }

  get categoryChartOpts(): Record<string, unknown> {
    const categories = this.stockCategories();
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} units ({d}%)' },
      series: [
        {
          type: 'pie',
          radius: ['45%', '70%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          padAngle: 2,
          itemStyle: { borderRadius: 6, borderColor: '#fff', borderWidth: 2 },
          label: {
            show: true,
            position: 'outside',
            formatter: '{b}\n{d}%',
            color: '#94a3b8',
            fontSize: 10,
            lineHeight: 14,
            fontWeight: 600,
          },
          emphasis: { itemStyle: { shadowBlur: 15, shadowOffsetX: 0, shadowColor: 'rgba(0,0,0,0.15)' } },
          animationDuration: 1000,
          animationEasing: 'cubicOut',
          labelLine: { length: 8, length2: 12, smooth: true },
          data:
            categories.length > 0
              ? categories.map((c) => ({ name: c.name, value: c.units, itemStyle: { color: c.color } }))
              : [{ name: 'No Stock', value: 0, itemStyle: { color: '#e2e8f0' } }],
        },
      ],
    };
  }

  getPriorityClass(priority: Priority): string {
    switch (priority) {
      case 'Urgent': return 'priority-urgent';
      case 'Medium': return 'priority-medium';
      case 'Normal': return 'priority-normal';
      default: return 'priority-normal';
    }
  }

  getPriorityColor(priority: Priority): string {
    switch (priority) {
      case 'Urgent': return '#ef4444';
      case 'Medium': return '#f59e0b';
      case 'Normal': return '#10b981';
      default: return '#10b981';
    }
  }

  getStatusClass(status: GRNStatus): string {
    switch (status) {
      case 'Pending': return 'status-pending';
      case 'Received': return 'status-received';
      case 'Rejected': return 'status-rejected';
      default: return '';
    }
  }

  processIssue(id: string): void {
    this.router.navigate(['/storekeeper/issuing']);
  }

  startInspection(id: string): void {
    this.router.navigate(['/storekeeper/receiving'], { queryParams: { tab: 'inspection', id } });
  }

  toggleScanner(): void {
    this.isScanning = !this.isScanning;
  }

  viewItemDetails(): void {
    this.router.navigate(['/storekeeper/inventory'], { queryParams: { search: this.scannedItem().sku } });
  }

  issueItem(): void {
    this.router.navigate(['/storekeeper/issuing']);
  }

  transferStock(): void {
    this.router.navigate(['/storekeeper/inventory/transfer']);
  }

  adjustStock(): void {
    this.router.navigate(['/storekeeper/inventory/adjustment']);
  }

  refreshData(): void {
    this.loadDashboardData();
  }

  viewAllGRNs(): void {
    this.router.navigate(['/storekeeper/receiving']);
  }

  receiveGRN(id: number | string): void {
    this.router.navigate(['/storekeeper/receiving'], { queryParams: { id } });
  }

  viewGRN(grn: GRN): void {
    this.router.navigate(['/storekeeper/receiving']);
  }

  formatNumber(n: number): string {
    return n.toLocaleString();
  }
}
