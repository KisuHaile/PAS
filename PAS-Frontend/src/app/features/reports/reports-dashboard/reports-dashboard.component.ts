import { Component, DestroyRef, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, GaugeChart, LineChart, PieChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import {
  DisposalReportDto,
  InventoryValuationReportDto,
  PropertyIssuanceReportDto,
  PropertyValuationReportDto,
  ReportsService,
  RequisitionHistoryReportDto,
  StockMovementReportDto,
} from '../../../core/services/reports.service';
import { ActivityLogDto, ActivityLogsService } from '../../../core/services/activity-logs.service';
import { ApiService } from '../../../core/services/api.service';
import { SignalRService } from '../../../core/services/signalr.service';
import { toCamelCaseDeep, unwrapPasEnvelope } from '../../../core/utils/pas-api-json.util';

echarts.use([
  LineChart,
  BarChart,
  PieChart,
  GaugeChart,
  TooltipComponent,
  GridComponent,
  LegendComponent,
  CanvasRenderer,
]);

interface ReportTab {
  id: string;
  label: string;
  icon: string;
  color: string;
}

interface KpiCard {
  label: string;
  value: string;
  trend: string;
  icon: string;
  color: string;
}

interface TableRow {
  id: string;
  [key: string]: string | number;
}

interface InspectionListItem {
  id: string;
  grnNumber?: string;
  isPassed?: boolean;
  deviationNotes?: string;
  inspectionDate?: string;
}

const CHART_PALETTE = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899'];

@Component({
  selector: 'app-reports-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, NgxEchartsDirective],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './reports-dashboard.component.html',
  styleUrl: './reports-dashboard.component.scss',
})
export class ReportsDashboardComponent implements OnInit {
  private readonly reportsService = inject(ReportsService);
  private readonly activityLogsService = inject(ActivityLogsService);
  private readonly apiService = inject(ApiService);
  private readonly signalRService = inject(SignalRService);
  private readonly destroyRef = inject(DestroyRef);
  readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  activeTab = signal<string>('valuation');
  dateRange = signal<string>('all');
  searchTerm = signal<string>('');
  isLoading = signal<boolean>(false);
  loadError = signal<string | null>(null);

  private readonly propertyValuation = signal<PropertyValuationReportDto | null>(null);
  private readonly propertyIssuance = signal<PropertyIssuanceReportDto | null>(null);
  private readonly requisitionHistory = signal<RequisitionHistoryReportDto | null>(null);
  private readonly inventoryValuation = signal<InventoryValuationReportDto | null>(null);
  private readonly stockMovement = signal<StockMovementReportDto | null>(null);
  private readonly disposalReport = signal<DisposalReportDto | null>(null);
  private readonly inspections = signal<InspectionListItem[]>([]);
  private readonly auditLogs = signal<ActivityLogDto[]>([]);

  tabs: ReportTab[] = [
    { id: 'valuation', label: 'Valuation Reports', icon: 'bi bi-currency-dollar', color: '#3b82f6' },
    { id: 'requisition', label: 'Requisition Reports', icon: 'bi bi-list-check', color: '#8b5cf6' },
    { id: 'stock', label: 'Stock Reports', icon: 'bi bi-boxes', color: '#10b981' },
    { id: 'issuance', label: 'Issuance Reports', icon: 'bi bi-file-text', color: '#f59e0b' },
    { id: 'compliance', label: 'Compliance Reports', icon: 'bi bi-shield-check', color: '#ef4444' },
    { id: 'audit', label: 'Audit Reports', icon: 'bi bi-file-earmark-spreadsheet', color: '#06b6d4' },
  ];

  ngOnInit(): void {
    if (!this.isBrowser) return;
    this.signalRService.startConnection();
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.loadAllReports();
      });
    this.loadAllReports();
  }

  private getDateBounds(): { fromDate: string; toDate: string } {
    const now = new Date();
    const toDate = now.toISOString();
    const from = new Date(now);

    switch (this.dateRange()) {
      case 'today':
        from.setHours(0, 0, 0, 0);
        break;
      case 'this-week':
        from.setDate(now.getDate() - 7);
        break;
      case 'this-month':
        from.setMonth(now.getMonth() - 1);
        break;
      case 'this-quarter':
        from.setMonth(now.getMonth() - 3);
        break;
      case 'this-year':
        from.setFullYear(now.getFullYear(), 0, 1);
        from.setHours(0, 0, 0, 0);
        break;
      default:
        from.setFullYear(2020, 0, 1);
        from.setHours(0, 0, 0, 0);
        break;
    }

    return { fromDate: from.toISOString(), toDate };
  }

  loadAllReports(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    const { fromDate, toDate } = this.getDateBounds();

    forkJoin({
      valuation: this.reportsService.getPropertyValuation().pipe(
        catchError(() => of(null)),
      ),
      issuance: this.reportsService.getPropertyIssuance({ fromDate, toDate }).pipe(
        catchError(() => of(null)),
      ),
      requisition: this.reportsService.getRequisitionHistory({ fromDate, toDate }).pipe(
        catchError(() => of(null)),
      ),
      inventory: this.reportsService.getInventoryValuation().pipe(
        catchError(() => of(null)),
      ),
      movement: this.reportsService.getStockMovement({ fromDate, toDate }).pipe(
        catchError(() => of(null)),
      ),
      disposal: this.reportsService.getDisposalReport({ fromDate, toDate }).pipe(
        catchError(() => of(null)),
      ),
      inspections: this.apiService.get<unknown>('Inspections', { pageNumber: 1, pageSize: 200 }).pipe(
        catchError(() => of(null)),
      ),
      audit: this.activityLogsService.getAll().pipe(
        catchError(() => of([] as ActivityLogDto[])),
      ),
    })
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe((res) => {
        this.propertyValuation.set(this.unwrapData<PropertyValuationReportDto>(res.valuation));
        this.propertyIssuance.set(this.unwrapData<PropertyIssuanceReportDto>(res.issuance));
        this.requisitionHistory.set(this.unwrapData<RequisitionHistoryReportDto>(res.requisition));
        this.inventoryValuation.set(this.unwrapData<InventoryValuationReportDto>(res.inventory));
        this.stockMovement.set(this.unwrapData<StockMovementReportDto>(res.movement));
        this.disposalReport.set(this.unwrapData<DisposalReportDto>(res.disposal));

        const inspRaw = this.unwrapData<{ items?: InspectionListItem[] } | InspectionListItem[]>(res.inspections);
        const inspList = Array.isArray(inspRaw) ? inspRaw : (inspRaw?.items ?? []);
        this.inspections.set(inspList);
        this.auditLogs.set(res.audit ?? []);
      });
  }

  private unwrapData<T>(raw: unknown): T | null {
    if (!raw) return null;
    const env = unwrapPasEnvelope<unknown>(raw);
    if (env.data !== undefined && env.data !== null) {
      return toCamelCaseDeep<T>(env.data);
    }
    return toCamelCaseDeep<T>(raw);
  }

  private formatEtb(value: number | undefined | null): string {
    const num = Number(value ?? 0);
    return `ETB ${num.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  }

  private formatShortDate(iso: string | undefined | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  private formatDateTime(iso: string | undefined | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private filteredByPurchaseDate<T extends { purchaseDate?: string }>(items: T[]): T[] {
    if (this.dateRange() === 'all') return items;
    const { fromDate, toDate } = this.getDateBounds();
    const fromMs = new Date(fromDate).getTime();
    const toMs = new Date(toDate).getTime();
    return items.filter((item) => {
      if (!item.purchaseDate) return false;
      const ms = new Date(item.purchaseDate).getTime();
      return Number.isFinite(ms) && ms >= fromMs && ms <= toMs;
    });
  }

  readonly kpiCards = computed<KpiCard[]>(() => {
    switch (this.activeTab()) {
      case 'valuation': {
        const report = this.propertyValuation();
        const props = this.filteredByPurchaseDate(report?.properties ?? []);
        const totalValue = props.reduce((sum, p) => sum + Number(p.totalValue || 0), 0);
        const totalQty = props.reduce((sum, p) => sum + Number(p.quantity || 0), 0);
        const distinctLocs = new Set(props.map((p) => p.location).filter(Boolean)).size;
        const distinctTypes = new Set(props.map((p) => p.propertyType).filter(Boolean)).size;
        return [
          {
            label: 'Total Property Value',
            value: this.formatEtb(totalValue),
            trend: `${props.length} registered ${props.length === 1 ? 'property' : 'properties'}`,
            icon: 'bi bi-currency-dollar',
            color: '#3b82f6',
          },
          {
            label: 'Registered Properties',
            value: String(props.length),
            trend: `${totalQty} total unit(s)`,
            icon: 'bi bi-buildings',
            color: '#10b981',
          },
          {
            label: 'Locations Covered',
            value: String(distinctLocs),
            trend: 'Active property locations',
            icon: 'bi bi-geo-alt',
            color: '#8b5cf6',
          },
          {
            label: 'Property Types',
            value: String(distinctTypes),
            trend: props.length > 0 ? `Avg: ${this.formatEtb(totalValue / props.length)}` : 'No valuations yet',
            icon: 'bi bi-tags',
            color: '#f59e0b',
          },
        ];
      }
      case 'requisition': {
        const s = this.requisitionHistory()?.summary;
        const total = s?.totalRequisitions ?? 0;
        const pending = s?.pendingCount ?? 0;
        const processed = (s?.approvedCount ?? 0) + (s?.issuedCount ?? 0) + (s?.completedCount ?? 0);
        const rejected = s?.rejectedCount ?? 0;
        return [
          { label: 'Total Requests', value: String(total), trend: `${s?.totalQuantity ?? 0} total qty`, icon: 'bi bi-list-check', color: '#8b5cf6' },
          { label: 'Pending', value: String(pending), trend: 'Awaiting approval', icon: 'bi bi-clock', color: '#f59e0b' },
          { label: 'Approved / Completed', value: String(processed), trend: `${Number(s?.fulfillmentRate ?? 0).toFixed(0)}% fulfillment`, icon: 'bi bi-check-circle', color: '#10b981' },
          { label: 'Rejected', value: String(rejected), trend: 'Declined requests', icon: 'bi bi-x-circle', color: '#ef4444' },
        ];
      }
      case 'stock': {
        const inv = this.inventoryValuation();
        const s = inv?.summary;
        const mov = this.stockMovement()?.summary;
        return [
          { label: 'Stocked Items', value: String(s?.totalItems ?? 0), trend: `${s?.totalQuantity ?? 0} total units`, icon: 'bi bi-boxes', color: '#10b981' },
          { label: 'Low Stock', value: String(s?.lowStockItems ?? 0), trend: `Out of stock: ${s?.outOfStockItems ?? 0}`, icon: 'bi bi-exclamation-triangle', color: '#f59e0b' },
          { label: 'Total Stock Value', value: this.formatEtb(s?.totalValue ?? 0), trend: 'Current valuation', icon: 'bi bi-currency-dollar', color: '#3b82f6' },
          { label: 'Warehouses', value: String(inv?.byWarehouse?.length ?? 0), trend: `${mov?.totalTransactions ?? 0} stock movements`, icon: 'bi bi-building', color: '#8b5cf6' },
        ];
      }
      case 'issuance': {
        const iss = this.propertyIssuance();
        const items = iss?.items ?? [];
        const depts = new Set(items.map((i) => i.department).filter(Boolean)).size;
        const disp = this.disposalReport()?.summary?.totalDisposals ?? 0;
        return [
          { label: 'Issue Vouchers (SIV)', value: String(iss?.totalVouchers ?? 0), trend: 'Issued vouchers in period', icon: 'bi bi-arrow-down-circle', color: '#f59e0b' },
          { label: 'Issued Items', value: String(iss?.totalIssuedItems ?? 0), trend: 'Total issued quantity', icon: 'bi bi-box-seam', color: '#3b82f6' },
          { label: 'Departments', value: String(depts), trend: 'Receiving departments', icon: 'bi bi-people', color: '#10b981' },
          { label: 'Disposal Records', value: String(disp), trend: 'Disposals in period', icon: 'bi bi-archive', color: '#ef4444' },
        ];
      }
      case 'compliance': {
        const insps = this.inspections();
        const passed = insps.filter((i) => i.isPassed).length;
        const passRate = insps.length > 0 ? Math.round((passed / insps.length) * 100) : 0;
        const disp = this.disposalReport()?.summary;
        const req = this.requisitionHistory()?.summary;
        return [
          { label: 'Inspections Logged', value: String(insps.length), trend: `${passed} passed`, icon: 'bi bi-clipboard-check', color: '#3b82f6' },
          { label: 'Inspection Pass Rate', value: insps.length > 0 ? `${passRate}%` : '—', trend: insps.length > 0 ? `${insps.length - passed} failed` : 'No inspections yet', icon: 'bi bi-shield-check', color: '#10b981' },
          { label: 'Disposals Logged', value: String(disp?.totalDisposals ?? 0), trend: `Pending: ${disp?.pendingApprovals ?? 0}`, icon: 'bi bi-exclamation-triangle', color: '#f59e0b' },
          { label: 'Audit Entries', value: String(this.auditLogs().length), trend: `${req?.totalRequisitions ?? 0} requisitions tracked`, icon: 'bi bi-file-earmark-check', color: '#8b5cf6' },
        ];
      }
      case 'audit': {
        const logs = this.auditLogs();
        const creates = logs.filter((l) => l.actionType === 'Create').length;
        const updates = logs.filter((l) => l.actionType === 'Update').length;
        const deletes = logs.filter((l) => l.actionType === 'Delete').length;
        return [
          { label: 'Total Audit Logs', value: String(logs.length), trend: 'Recorded system events', icon: 'bi bi-journal-text', color: '#06b6d4' },
          { label: 'Created Records', value: String(creates), trend: 'New entities added', icon: 'bi bi-plus-circle', color: '#10b981' },
          { label: 'Updated Records', value: String(updates), trend: 'Entity modifications', icon: 'bi bi-pencil-square', color: '#3b82f6' },
          { label: 'Deleted Records', value: String(deletes), trend: 'Removed records', icon: 'bi bi-trash', color: '#ef4444' },
        ];
      }
      default:
        return [];
    }
  });

  readonly chartOptions = computed<Record<string, unknown>>(() => {
    switch (this.activeTab()) {
      case 'valuation': {
        const props = this.filteredByPurchaseDate(this.propertyValuation()?.properties ?? []);
        const byType = new Map<string, number>();
        for (const p of props) {
          const key = p.propertyType || 'Uncategorized';
          byType.set(key, (byType.get(key) ?? 0) + Number(p.totalValue || 0));
        }
        return this.barOpts(Array.from(byType.keys()), Array.from(byType.values()), '#3b82f6', 'ETB {value}');
      }
      case 'requisition': {
        const depts = this.requisitionHistory()?.byDepartment ?? [];
        return this.barOpts(
          depts.map((d) => d.department || 'General'),
          depts.map((d) => d.count),
          '#8b5cf6',
        );
      }
      case 'stock': {
        const warehouses = this.inventoryValuation()?.byWarehouse ?? [];
        return this.barOpts(
          warehouses.map((w) => w.warehouseName || 'Unknown'),
          warehouses.map((w) => w.totalQuantity),
          '#10b981',
        );
      }
      case 'issuance': {
        const items = this.propertyIssuance()?.items ?? [];
        const byStatus = new Map<string, number>();
        for (const i of items) {
          const k = i.status || 'Issued';
          byStatus.set(k, (byStatus.get(k) ?? 0) + 1);
        }
        return this.barOpts(Array.from(byStatus.keys()), Array.from(byStatus.values()), '#f59e0b');
      }
      case 'compliance': {
        const insps = this.inspections();
        const disp = this.disposalReport()?.summary?.totalDisposals ?? 0;
        const reqs = this.requisitionHistory()?.summary?.totalRequisitions ?? 0;
        const logs = this.auditLogs().length;
        return this.barOpts(
          ['Inspections', 'Disposals', 'Requisitions', 'Audit Events'],
          [insps.length, disp, reqs, logs],
          '#10b981',
        );
      }
      case 'audit': {
        const logs = this.auditLogs();
        const byAction = new Map<string, number>();
        for (const l of logs) {
          const k = l.actionType || l.action || 'Activity';
          byAction.set(k, (byAction.get(k) ?? 0) + 1);
        }
        return this.barOpts(Array.from(byAction.keys()), Array.from(byAction.values()), '#06b6d4');
      }
      default:
        return {};
    }
  });

  readonly chartOptions2 = computed<Record<string, unknown>>(() => {
    switch (this.activeTab()) {
      case 'valuation': {
        const props = this.filteredByPurchaseDate(this.propertyValuation()?.properties ?? []);
        const byLoc = new Map<string, number>();
        for (const p of props) {
          const key = p.location || 'Unassigned';
          byLoc.set(key, (byLoc.get(key) ?? 0) + Number(p.totalValue || 0));
        }
        return this.pieOpts(
          Array.from(byLoc.entries()).map(([name, value], i) => ({
            name,
            value,
            itemStyle: { color: CHART_PALETTE[i % CHART_PALETTE.length] },
          })),
        );
      }
      case 'requisition': {
        const statuses = this.requisitionHistory()?.byStatus ?? [];
        return this.pieOpts(
          statuses.map((s, i) => ({
            name: s.status || 'Unknown',
            value: s.count,
            itemStyle: { color: CHART_PALETTE[i % CHART_PALETTE.length] },
          })),
        );
      }
      case 'stock': {
        const cats = this.inventoryValuation()?.byCategory ?? [];
        return this.pieOpts(
          cats.map((c, i) => ({
            name: c.categoryName || 'Uncategorized',
            value: c.totalValue,
            itemStyle: { color: CHART_PALETTE[i % CHART_PALETTE.length] },
          })),
        );
      }
      case 'issuance': {
        const items = this.propertyIssuance()?.items ?? [];
        const byDept = new Map<string, number>();
        for (const i of items) {
          const k = i.department || 'General';
          byDept.set(k, (byDept.get(k) ?? 0) + 1);
        }
        return this.pieOpts(
          Array.from(byDept.entries()).map(([name, value], i) => ({
            name,
            value,
            itemStyle: { color: CHART_PALETTE[i % CHART_PALETTE.length] },
          })),
        );
      }
      case 'compliance': {
        const insps = this.inspections();
        const passed = insps.filter((i) => i.isPassed).length;
        const failed = insps.length - passed;
        if (insps.length === 0) return this.pieOpts([]);
        return this.pieOpts([
          { name: 'Passed', value: passed, itemStyle: { color: '#10b981' } },
          { name: 'Failed', value: failed, itemStyle: { color: '#ef4444' } },
        ]);
      }
      case 'audit': {
        const logs = this.auditLogs();
        const byEntity = new Map<string, number>();
        for (const l of logs) {
          const k = l.entityType || 'System';
          byEntity.set(k, (byEntity.get(k) ?? 0) + 1);
        }
        return this.pieOpts(
          Array.from(byEntity.entries()).map(([name, value], i) => ({
            name,
            value,
            itemStyle: { color: CHART_PALETTE[i % CHART_PALETTE.length] },
          })),
        );
      }
      default:
        return {};
    }
  });

  readonly tableColumns = computed<{ label: string; key: string }[]>(() => {
    switch (this.activeTab()) {
      case 'valuation':
        return [
          { label: 'Tag #', key: 'tagNumber' },
          { label: 'Property', key: 'property' },
          { label: 'Type', key: 'type' },
          { label: 'Category', key: 'category' },
          { label: 'Location', key: 'location' },
          { label: 'Qty', key: 'qty' },
          { label: 'Unit Price', key: 'unitPrice' },
          { label: 'Total Value', key: 'totalValue' },
        ];
      case 'requisition':
        return [
          { label: 'SR Number', key: 'srNumber' },
          { label: 'Requester', key: 'requester' },
          { label: 'Department', key: 'department' },
          { label: 'Items', key: 'items' },
          { label: 'Qty', key: 'qty' },
          { label: 'Status', key: 'status' },
          { label: 'Date', key: 'date' },
        ];
      case 'stock':
        return [
          { label: 'Item Name', key: 'itemName' },
          { label: 'SKU', key: 'sku' },
          { label: 'Category', key: 'category' },
          { label: 'Stock', key: 'stock' },
          { label: 'Unit Price', key: 'unitPrice' },
          { label: 'Total Value', key: 'totalValue' },
          { label: 'Status', key: 'status' },
        ];
      case 'issuance':
        return [
          { label: 'SIV No', key: 'sivNumber' },
          { label: 'Recipient', key: 'recipient' },
          { label: 'Department', key: 'department' },
          { label: 'Issued By', key: 'issuedBy' },
          { label: 'Status', key: 'status' },
          { label: 'Date', key: 'date' },
        ];
      case 'compliance':
        return [
          { label: 'Record Type', key: 'recordType' },
          { label: 'Reference', key: 'reference' },
          { label: 'Details', key: 'details' },
          { label: 'Status', key: 'status' },
          { label: 'Date', key: 'date' },
        ];
      case 'audit':
        return [
          { label: 'User', key: 'user' },
          { label: 'Action', key: 'action' },
          { label: 'Resource', key: 'resource' },
          { label: 'Details', key: 'details' },
          { label: 'Timestamp', key: 'timestamp' },
        ];
      default:
        return [];
    }
  });

  readonly rawTableData = computed<TableRow[]>(() => {
    switch (this.activeTab()) {
      case 'valuation': {
        const props = this.filteredByPurchaseDate(this.propertyValuation()?.properties ?? []);
        return props.map((p) => ({
          id: p.id,
          tagNumber: p.tagNumber || '—',
          property: p.name || '—',
          type: p.propertyType || '—',
          category: p.category || '—',
          location: p.location || 'Unassigned',
          qty: p.quantity ?? 1,
          unitPrice: this.formatEtb(p.unitPrice),
          totalValue: this.formatEtb(p.totalValue),
        }));
      }
      case 'requisition': {
        const reqs = this.requisitionHistory()?.requisitions ?? [];
        return reqs.map((r) => ({
          id: r.id,
          srNumber: r.srNumber || '—',
          requester: r.requesterName || '—',
          department: r.department || 'General',
          items: (r.items ?? []).map((i) => `${i.itemName} (${i.requestedQty})`).join(', ') || `${r.itemCount} item(s)`,
          qty: r.totalQuantity ?? 0,
          status: r.status || 'Pending',
          date: this.formatShortDate(r.requestDate),
        }));
      }
      case 'stock': {
        const items = this.inventoryValuation()?.items ?? [];
        return items.map((item) => ({
          id: item.itemId,
          itemName: item.itemName || '—',
          sku: item.sku || '—',
          category: item.categoryName || 'Uncategorized',
          stock: `${item.currentQuantity} ${item.unitOfMeasure || ''}`.trim(),
          unitPrice: this.formatEtb(item.averageCost),
          totalValue: this.formatEtb(item.totalValue),
          status: item.status || 'In Stock',
        }));
      }
      case 'issuance': {
        const items = this.propertyIssuance()?.items ?? [];
        return items.map((v) => ({
          id: v.voucherId,
          sivNumber: v.sivNumber || '—',
          recipient: v.recipientName || '—',
          department: v.department || 'General',
          issuedBy: v.issuedBy || '—',
          status: v.status || 'Issued',
          date: this.formatShortDate(v.issueDate),
        }));
      }
      case 'compliance': {
        const rows: TableRow[] = [];
        for (const insp of this.inspections()) {
          rows.push({
            id: `insp-${insp.id}`,
            recordType: 'Inspection',
            reference: insp.grnNumber || insp.id,
            details: insp.deviationNotes || (insp.isPassed ? 'Passed quality check' : 'Failed inspection'),
            status: insp.isPassed ? 'Compliant' : 'Rejected',
            date: this.formatShortDate(insp.inspectionDate),
          });
        }
        for (const disp of this.disposalReport()?.disposals ?? []) {
          rows.push({
            id: `disp-${disp.id}`,
            recordType: 'Disposal',
            reference: disp.itemName || disp.itemSKU || disp.id,
            details: `${disp.quantity} unit(s) · ${disp.reason || disp.method || 'Disposed'}`,
            status: disp.status || 'Pending',
            date: this.formatShortDate(disp.disposalDate),
          });
        }
        return rows;
      }
      case 'audit': {
        return this.auditLogs().map((log) => ({
          id: log.id,
          user: log.user || 'System',
          action: log.action || 'Activity',
          resource: log.entityType || '—',
          details: log.details || '—',
          timestamp: this.formatDateTime(log.timestamp),
        }));
      }
      default:
        return [];
    }
  });

  readonly tableData = computed<TableRow[]>(() => {
    const q = this.searchTerm().trim().toLowerCase();
    const rows = this.rawTableData();
    if (!q) return rows;
    return rows.filter((row) =>
      Object.values(row).some((val) => String(val ?? '').toLowerCase().includes(q)),
    );
  });

  private barOpts(labels: string[], values: number[], color: string, labelFormatter?: string): Record<string, unknown> {
    if (labels.length === 0) {
      return {
        title: {
          text: 'No data recorded in the system yet',
          left: 'center',
          top: 'middle',
          textStyle: { color: '#94a3b8', fontSize: 13, fontWeight: 500 },
        },
      };
    }
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '10%', containLabel: true },
      xAxis: { type: 'category', data: labels, axisLabel: { color: '#94a3b8' } },
      yAxis: {
        type: 'value',
        axisLabel: labelFormatter
          ? { color: '#94a3b8', formatter: labelFormatter }
          : { color: '#94a3b8' },
      },
      series: [
        {
          type: 'bar',
          data: values,
          itemStyle: { color, borderRadius: [6, 6, 0, 0] },
          barWidth: '42%',
        },
      ],
    };
  }

  private pieOpts(data: Array<{ name: string; value: number; itemStyle: { color: string } }>): Record<string, unknown> {
    if (data.length === 0) {
      return {
        title: {
          text: 'No data recorded in the system yet',
          left: 'center',
          top: 'middle',
          textStyle: { color: '#94a3b8', fontSize: 13, fontWeight: 500 },
        },
      };
    }
    return {
      tooltip: { trigger: 'item' },
      series: [
        {
          type: 'pie',
          radius: ['45%', '70%'],
          avoidLabelOverlap: true,
          label: { show: true, position: 'outside', formatter: '{b}: {c} ({d}%)', color: '#94a3b8', fontSize: 11 },
          data,
        },
      ],
    };
  }

  setActiveTab(tabId: string): void {
    this.activeTab.set(tabId);
    this.searchTerm.set('');
  }

  onDateRangeChange(value: string): void {
    this.dateRange.set(value);
    this.loadAllReports();
  }

  getStatusClass(status: string): string {
    const s = status.toLowerCase();
    if (s === 'active' || s === 'approved' || s === 'compliant' || s === 'in stock' || s === 'issued' || s === 'completed') {
      return 'status-success';
    }
    if (s === 'pending' || s === 'needs review' || s === 'low stock' || s === 'pending_approval') {
      return 'status-warning';
    }
    if (s === 'rejected' || s === 'critical' || s === 'out of stock') {
      return 'status-danger';
    }
    return 'status-info';
  }

  selectedItem: TableRow | null = null;
  showDetailModal = false;

  viewItem(row: TableRow): void {
    this.selectedItem = row;
    this.showDetailModal = true;
  }

  closeDetail(): void {
    this.showDetailModal = false;
    this.selectedItem = null;
  }

  exportReport(): void {
    const cols = this.tableColumns();
    const rows = this.tableData();
    const header = cols.map((c) => `"${c.label.replace(/"/g, '""')}"`).join(',');
    const body = rows.map((row) =>
      cols.map((c) => `"${String(row[c.key] ?? '').replace(/"/g, '""')}"`).join(','),
    );
    const csv = [header, ...body].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pas-${this.activeTab()}-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  printReport(): void {
    window.print();
  }
}
