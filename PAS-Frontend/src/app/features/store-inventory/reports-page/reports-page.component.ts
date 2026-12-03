import { Component, signal, computed, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { InventoryService } from '../../../core/services/inventory.service';
import {
  InventoryValuationItemDto,
  MovementTrendDto,
  ReportsService,
  StockMovementReportDto,
} from '../../../core/services/reports.service';
import { WarehousesService, WarehouseDto } from '../../../core/services/warehouses.service';
import { CrossRoleService, FlowSIV } from '../../../core/services/cross-role.service';
import { ReceivingNotesService } from '../../../core/services/receiving-notes.service';
import { UsersService, User } from '../../../core/services/users.service';
import { ToastService } from '../../../core/services/toast.service';

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  TooltipComponent,
  GridComponent,
  LegendComponent,
  CanvasRenderer,
]);

type StockStatus = 'In Stock' | 'Low Stock' | 'Out of Stock';
type ReportTab = 'stock' | 'issuance' | 'receiving';

interface StockItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  warehouse: string;
  warehouseNames: string[];
  quantity: number;
  unitPrice: number;
  total: number;
  status: StockStatus;
}

interface TrendBar {
  label: string;
  height: number;
  value: number;
}

interface IssuanceRecord {
  date: string;
  sivNumber: string;
  requester: string;
  department: string;
  item: string;
  quantity: number;
  value: number;
}

interface ReceivingRecord {
  id?: string;
  date: string;
  grnNumber: string;
  supplier: string;
  items: number;
  quantity: number;
  value: number;
  status: string;
}

interface DeptBreakdown {
  name: string;
  percentage: number;
  units: number;
  value: number;
}

interface CategoryBreakdownItem {
  name: string;
  percentage: number;
  units: number;
  value: number;
}

interface TopValueItem {
  name: string;
  value: number;
  percentage: number;
}

interface SupplierPerf {
  name: string;
  percentage: number;
  value: number;
  grns: number;
}

@Component({
  selector: 'app-reports-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NgxEchartsDirective],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './reports-page.component.html',
  styleUrls: ['./reports-page.component.scss'],
})
export class ReportsPageComponent implements OnInit {
  private readonly reportsService = inject(ReportsService);
  private readonly inventoryService = inject(InventoryService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly crossRoleService = inject(CrossRoleService);
  private readonly receivingNotesService = inject(ReceivingNotesService);
  private readonly usersService = inject(UsersService);
  private readonly toast = inject(ToastService);

  activeTab: ReportTab = 'stock';

  readonly startDate = signal(this.daysAgoIsoDate(30));
  readonly endDate = signal(this.todayIsoDate());
  readonly warehouseFilter = signal('All Warehouses');
  readonly categoryFilter = signal('All Categories');
  readonly statusFilter = signal('All Status');
  readonly departmentFilter = signal('All Departments');
  readonly supplierFilter = signal('All Suppliers');
  readonly requesterFilter = signal('All Requesters');
  readonly isLoading = signal(false);
  readonly reportGenerated = signal(false);
  readonly lastRunTime = signal<Date | null>(null);
  readonly loadError = signal('');

  readonly statuses: StockStatus[] = ['In Stock', 'Low Stock', 'Out of Stock'];
  readonly rawSuppliers = computed(() =>
    this.uniqueSorted(
      this.receivings()
        .map((r) => r.supplier)
        .filter((s) => !!s && s !== 'Unknown Supplier')
    )
  );

  readonly supplierOptions = computed(() => {
    const list = this.rawSuppliers();
    return list.length > 0 ? ['All Suppliers', ...list] : ['No Suppliers Available'];
  });
  readonly departments = ['All Departments', 'IT', 'HR', 'Finance', 'Operations', 'Marketing'];
  private readonly dbUsers = signal<string[]>([]);

  readonly requesterOptions = computed(() => {

    const fromSivs = this.issuances().map((i) => i.requester).filter((r) => !!r && r !== 'N/A');
    const fromDb = this.dbUsers();
  
    const defaults = ['Staff Employee', 'Operations Manager', 'Head Storekeeper', 'System Administrator'];

    const allUsers = [...new Set([...(fromDb.length > 0 ? fromDb : defaults), ...fromSivs])].sort();
    return ['All Requesters', ...allUsers];
  });

  // ── Stock Data ──
  private readonly valuationItems = signal<StockItem[]>([]);
  private readonly movementReport = signal<StockMovementReportDto | null>(null);
  private readonly warehouses = signal<WarehouseDto[]>([]);

  readonly warehouseOptions = computed(() => [
    'All Warehouses',
    ...this.uniqueSorted([
      ...this.warehouses().map((w) => w.warehouseName),
      ...this.valuationItems().flatMap((i) => i.warehouseNames),
    ]),
  ]);

  readonly categoryOptions = computed(() => [
    'All Categories',
    ...this.uniqueSorted(this.valuationItems().map((i) => i.category)),
  ]);

  readonly filteredItems = computed(() => {
    const warehouse = this.warehouseFilter();
    const category = this.categoryFilter();
    const status = this.statusFilter();
    return this.valuationItems().filter((item) => {
      const mw = warehouse === 'All Warehouses' || item.warehouseNames.includes(warehouse);
      const mc = category === 'All Categories' || item.category === category;
      const ms = status === 'All Status' || item.status === status;
      return mw && mc && ms;
    });
  });

  readonly totalItems = computed(() => this.filteredItems().length);
  readonly totalValue = computed(() => this.filteredItems().reduce((s, i) => s + i.total, 0));
  readonly totalUnits = computed(() => this.filteredItems().reduce((s, i) => s + i.quantity, 0));
  readonly turnoverRate = computed(() => {
    const u = Math.max(this.totalUnits(), 1);
    const o = this.movementReport()?.summary?.totalQuantityOut ?? 0;
    return `${(o / u).toFixed(1)}x`;
  });
  readonly avgStockLevel = computed(() => `${Math.round(this.totalUnits() / Math.max(this.totalItems(), 1))} units/item`);

  readonly avgPerDeptValue = computed(() => this.formatValue(this.totalIssuedValue() / Math.max(this.issuanceByDept().length, 1)));
  readonly avgPerGRNValue = computed(() => this.formatValue(this.totalReceivedValue() / Math.max(this.totalGRNs(), 1)));

  readonly categoryBreakdown = computed<CategoryBreakdownItem[]>(() => {
    const items = this.filteredItems();
    const map = new Map<string, { units: number; value: number }>();
    for (const item of items) {
      const e = map.get(item.category) ?? { units: 0, value: 0 };
      e.units += item.quantity;
      e.value += item.total;
      map.set(item.category, e);
    }
    const max = Math.max(...[...map.values()].map((e) => e.value), 1);
    return [...map.entries()]
      .map(([name, e]) => ({ name, units: e.units, value: e.value, percentage: Math.round((e.value / max) * 100) }))
      .sort((a, b) => b.value - a.value);
  });

  readonly topItemsByValue = computed<TopValueItem[]>(() => {
    const items = [...this.filteredItems()].sort((a, b) => b.total - a.total).slice(0, 10);
    const max = Math.max(...items.map((i) => i.total), 1);
    return items.map((i) => ({ name: i.name, value: i.total, percentage: Math.round((i.total / max) * 100) }));
  });

  readonly trendBars = computed(() => this.toTrendBars(this.movementReport()?.dailyTrend ?? []));

  // ── Issuance Data ──
  readonly issuances = signal<IssuanceRecord[]>([]);
  readonly issuanceFiltered = computed(() => {
    const dept = this.departmentFilter();
    const req = this.requesterFilter();
    return this.issuances().filter((i) => {
      const md = dept === 'All Departments' || i.department === dept;
      const mr = req === 'All Requesters' || i.requester === req;
      return md && mr;
    });
  });

  readonly issuanceByDept = computed<DeptBreakdown[]>(() => {
    const items = this.issuanceFiltered();
    const map = new Map<string, { units: number; value: number }>();
    for (const i of items) {
      const e = map.get(i.department) ?? { units: 0, value: 0 };
      e.units += i.quantity;
      e.value += i.value;
      map.set(i.department, e);
    }
    const max = Math.max(...[...map.values()].map((e) => e.value), 1);
    return [...map.entries()]
      .map(([name, e]) => ({ name, units: e.units, value: e.value, percentage: Math.round((e.value / max) * 100) }))
      .sort((a, b) => b.value - a.value);
  });

  readonly totalSIVs = computed(() => this.issuanceFiltered().length);
  readonly totalIssuedValue = computed(() => this.issuanceFiltered().reduce((s, i) => s + i.value, 0));
  readonly totalIssuedQty = computed(() => this.issuanceFiltered().reduce((s, i) => s + i.quantity, 0));

  // ── Receiving Data ──
  readonly receivings = signal<ReceivingRecord[]>([]);
  readonly receivingFiltered = computed(() => {
    const sup = this.supplierFilter();
    const st = this.statusFilter();
    return this.receivings().filter((r) => {
      const ms = sup === 'All Suppliers' || r.supplier === sup;
      const mst = st === 'All Status' ||
        (st === 'Passed' && ['Passed', 'Approved', 'Completed'].includes(r.status)) ||
        (st === 'Pending' && ['Pending', 'PendingInspection', 'Under Review'].includes(r.status)) ||
        (st === 'Failed' && ['Failed', 'Rejected', 'Returned'].includes(r.status)) ||
        r.status === st;
      return ms && mst;
    });
  });

  readonly receivingBySupplier = computed<SupplierPerf[]>(() => {
    const items = this.receivingFiltered();
    const map = new Map<string, { value: number; grns: number }>();
    for (const r of items) {
      const e = map.get(r.supplier) ?? { value: 0, grns: 0 };
      e.value += r.value;
      e.grns += 1;
      map.set(r.supplier, e);
    }
    const max = Math.max(...[...map.values()].map((e) => e.value), 1);
    return [...map.entries()]
      .map(([name, e]) => ({ name, value: e.value, grns: e.grns, percentage: Math.round((e.value / max) * 100) }))
      .sort((a, b) => b.value - a.value);
  });

  readonly totalGRNs = computed(() => this.receivingFiltered().length);
  readonly totalReceivedValue = computed(() => this.receivingFiltered().reduce((s, r) => s + r.value, 0));
  readonly totalReceivedQty = computed(() => this.receivingFiltered().reduce((s, r) => s + r.quantity, 0));

  // ── ECharts options ──
  get stockChartOpts(): Record<string, unknown> {
    const cats = this.categoryBreakdown();
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '10%', containLabel: true },
      xAxis: { type: 'category', data: cats.map((c) => c.name), axisLabel: { color: '#94a3b8' } },
      yAxis: { type: 'value', axisLabel: { color: '#94a3b8', formatter: '${v}' } },
      series: [{
        type: 'bar',
        data: cats.map((c) => c.value),
        itemStyle: { color: '#3b82f6', borderRadius: [6, 6, 0, 0] },
        barWidth: '45%',
      }],
    };
  }

  get stockPieOpts(): Record<string, unknown> {
    const items = this.filteredItems();
    const inStock = items.filter((i) => i.status === 'In Stock').length;
    const lowStock = items.filter((i) => i.status === 'Low Stock').length;
    const outStock = items.filter((i) => i.status === 'Out of Stock').length;
    return {
      tooltip: { trigger: 'item' },
      series: [{
        type: 'pie',
        radius: ['50%', '75%'],
        avoidLabelOverlap: false,
        label: { show: true, position: 'outside', formatter: '{b}: {d}%', color: '#94a3b8', fontSize: 11 },
        data: [
          { value: inStock, name: 'In Stock', itemStyle: { color: '#10b981' } },
          { value: lowStock, name: 'Low Stock', itemStyle: { color: '#f59e0b' } },
          { value: outStock, name: 'Out of Stock', itemStyle: { color: '#ef4444' } },
        ],
      }],
    };
  }

  get issuanceChartOpts(): Record<string, unknown> {
    const depts = this.issuanceByDept();
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '10%', containLabel: true },
      xAxis: { type: 'category', data: depts.map((d) => d.name), axisLabel: { color: '#94a3b8', rotate: 15 } },
      yAxis: { type: 'value', axisLabel: { color: '#94a3b8', formatter: '${v}' } },
      series: [{
        type: 'bar',
        data: depts.map((d) => d.value),
        itemStyle: { color: '#f59e0b', borderRadius: [6, 6, 0, 0] },
        barWidth: '45%',
      }],
    };
  }

  get issuanceLineOpts(): Record<string, unknown> {
    const items = this.issuanceFiltered();
    const byDate = new Map<string, number>();
    for (const i of items) {
      byDate.set(i.date, (byDate.get(i.date) ?? 0) + i.value);
    }
    const sorted = [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '10%', containLabel: true },
      xAxis: { type: 'category', data: sorted.map(([d]) => d), axisLabel: { color: '#94a3b8', rotate: 15 } },
      yAxis: { type: 'value', axisLabel: { color: '#94a3b8', formatter: '${v}' } },
      series: [{
        type: 'line',
        data: sorted.map(([, v]) => v),
        smooth: true,
        lineStyle: { color: '#8b5cf6', width: 3 },
        itemStyle: { color: '#8b5cf6' },
        areaStyle: { color: 'rgba(139, 92, 246, 0.1)' },
      }],
    };
  }

  get receivingChartOpts(): Record<string, unknown> {
    const suppliers = this.receivingBySupplier();
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '10%', containLabel: true },
      xAxis: { type: 'category', data: suppliers.map((s) => s.name), axisLabel: { color: '#94a3b8', rotate: 15 } },
      yAxis: { type: 'value', axisLabel: { color: '#94a3b8', formatter: '${v}' } },
      series: [{
        type: 'bar',
        data: suppliers.map((s) => s.value),
        itemStyle: { color: '#10b981', borderRadius: [6, 6, 0, 0] },
        barWidth: '45%',
      }],
    };
  }

  get receivingPieOpts(): Record<string, unknown> {
    const items = this.receivingFiltered();

    const passed = items.filter((r) =>
      ['Passed', 'Approved', 'Completed'].includes(r.status)
    ).length;

    const pending = items.filter((r) =>
      ['Pending', 'PendingInspection', 'Under Review'].includes(r.status)
    ).length;

    const failed = items.filter((r) =>
      ['Failed', 'Rejected', 'Returned'].includes(r.status)
    ).length;

    const chartData = [
      { value: passed, name: 'Approved', itemStyle: { color: '#10b981' } },
      { value: pending, name: 'Under Review', itemStyle: { color: '#f59e0b' } },
      { value: failed, name: 'Rejected', itemStyle: { color: '#ef4444' } },
    ].filter(d => d.value > 0);

    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      series: [{
        type: 'pie',
        radius: ['50%', '75%'],
        avoidLabelOverlap: false,
        label: {
          show: chartData.length > 0,
          position: 'outside',
          formatter: '{b}: {d}%',
          color: '#94a3b8',
          fontSize: 11
        },
        data: chartData.length > 0 ? chartData : [{ value: 0, name: 'No Data' }],
      }],
    };
  }

  ngOnInit(): void {
    this.loadAllData();
  }

  generateReport(): void {
    this.loadAllData();
  }

  setActiveTab(tab: ReportTab): void {
    this.activeTab = tab;
  }

  formatValue(value: number): string {
    if (value >= 1_000_000) return '$' + (value / 1_000_000).toFixed(2) + 'M';
    if (value >= 1_000) return '$' + (value / 1_000).toFixed(1) + 'K';
    return '$' + Math.round(value).toLocaleString();
  }

  formatExactCurrency(value: number): string {
    return '$' + Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  getStatusIcon(status: string): string {
    const icons: Record<string, string> = {
      'In Stock': '\u2705',
      'Low Stock': '\u26A0\uFE0F',
      'Out of Stock': '\u274C',
      'Pending': '\u23F3',
      'Passed': '\u2705',
      'Failed': '\u274C',
    };
    return icons[status] || '\u2139\uFE0F';
  }

  getMonthName(month: number): string {
    return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][month - 1] || '';
  }

  exportToExcel(): void {
    let headers: string[] = [];
    let rows: string[][] = [];
    if (this.activeTab === 'stock') {
      headers = ['SKU', 'Name', 'Category', 'Warehouse', 'Quantity', 'Unit Price', 'Total', 'Status'];
      rows = this.filteredItems().map((i) => [i.sku, i.name, i.category, i.warehouse, String(i.quantity), String(i.unitPrice), String(i.total), i.status]);
    } else if (this.activeTab === 'issuance') {
      headers = ['Date', 'SIV #', 'Requester', 'Department', 'Item', 'Quantity', 'Value'];
      rows = this.issuanceFiltered().map((i) => [i.date, i.sivNumber, i.requester, i.department, i.item, String(i.quantity), String(i.value)]);
    } else {
      headers = ['Date', 'GRN #', 'Supplier', 'Items', 'Quantity', 'Value', 'Status'];
      rows = this.receivingFiltered().map((r) => [r.date, r.grnNumber, r.supplier, String(r.items), String(r.quantity), String(r.value), r.status]);
    }
    const csv = [headers.join(','), ...rows.map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${this.activeTab}-report.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async exportToPDF(): Promise<void> {
    const { jsPDF } = await import('jspdf');
    const autoTable = (await import('jspdf-autotable')).default;

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

    let title = '';
    let headers: string[] = [];
    let rows: string[][] = [];
    let summaryText = '';

    if (this.activeTab === 'stock') {
      title = 'Inventory Stock & Valuation Report';
      const lowStock = this.filteredItems().filter((i) => i.status === 'Low Stock').length;
      summaryText = `Total Items: ${this.totalItems()} | Total Units: ${this.totalUnits()} | Total Value: ${this.formatValue(this.totalValue())} | Low Stock: ${lowStock}`;
      headers = ['SKU', 'Name', 'Category', 'Warehouse', 'Quantity', 'Unit Price', 'Total Value', 'Status'];
      rows = this.filteredItems().map((i) => [
        i.sku,
        i.name,
        i.category,
        i.warehouse,
        String(i.quantity),
        this.formatExactCurrency(i.unitPrice),
        this.formatExactCurrency(i.total),
        i.status,
      ]);
    } else if (this.activeTab === 'issuance') {
      title = 'Store Issue & Material Issuance Report';
      summaryText = `Total SIVs: ${this.totalSIVs()} | Total Units Issued: ${this.totalIssuedQty()} | Total Issued Value: ${this.formatValue(this.totalIssuedValue())}`;
      headers = ['Date', 'SIV #', 'Requester', 'Department', 'Item', 'Quantity', 'Total Value'];
      rows = this.issuanceFiltered().map((i) => [
        i.date,
        i.sivNumber,
        i.requester,
        i.department,
        i.item,
        String(i.quantity),
        this.formatExactCurrency(i.value),
      ]);
    } else {
      title = 'Goods Receiving & Inspection Report';
      summaryText = `Total GRNs: ${this.totalGRNs()} | Total Units Received: ${this.totalReceivedQty()} | Total Received Value: ${this.formatValue(this.totalReceivedValue())}`;
      headers = ['Date', 'GRN #', 'Supplier', 'Items', 'Quantity', 'Total Value', 'Status'];
      rows = this.receivingFiltered().map((r) => [
        r.date,
        r.grnNumber,
        r.supplier,
        String(r.items),
        String(r.quantity),
        this.formatExactCurrency(r.value),
        r.status,
      ]);
    }

    doc.setFontSize(16);
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.text('PAS - Property & Asset Management System', 14, 15);

    doc.setFontSize(12);
    doc.setTextColor(79, 70, 229);
    doc.text(title, 14, 23);

    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.text(`Generated on: ${new Date().toLocaleDateString()} | ${summaryText}`, 14, 29);

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.4);
    doc.line(14, 32, 283, 32);

    autoTable(doc, {
      startY: 36,
      head: [headers],
      body: rows.length > 0 ? rows : [['No records available for the selected filters', ...new Array(headers.length - 1).fill('')]],
      theme: 'striped',
      headStyles: {
        fillColor: [79, 70, 229],
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 9,
      },
      styles: {
        fontSize: 8.5,
        cellPadding: 3,
        textColor: [30, 41, 59],
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      didDrawPage: (data: any) => {
        const pageCount = (doc.internal as any).getNumberOfPages();
        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        doc.text(
          `Page ${data.pageNumber} of ${pageCount}`,
          doc.internal.pageSize.getWidth() - 25,
          doc.internal.pageSize.getHeight() - 8
        );
        doc.text(
          'PAS Inventory Management System - Confidential Report',
          14,
          doc.internal.pageSize.getHeight() - 8
        );
      },
    });

    doc.save(`${this.activeTab}-report-${this.todayIsoDate()}.pdf`);
  }

  emailReport(): void {
    const subject = encodeURIComponent(`${this.activeTab.charAt(0).toUpperCase() + this.activeTab.slice(1)} Report`);
    window.location.href = `mailto:?subject=${subject}`;
  }

  printReport(): void {
    window.print();
  }

  showScheduleModal = signal(false);
  scheduleFrequency = signal('weekly');
  scheduleEmail = signal('');
  scheduleDate = signal(this.todayIsoDate());

  scheduleReport(): void {
    // Restore any previously saved schedule for this tab
    try {
      const saved = localStorage.getItem(`pas_scheduled_report_${this.activeTab}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.frequency) this.scheduleFrequency.set(parsed.frequency);
        if (parsed.recipient) this.scheduleEmail.set(parsed.recipient);
        if (parsed.startDate) this.scheduleDate.set(parsed.startDate);
      }
    } catch {
      // Ignore local storage errors
    }
    this.showScheduleModal.set(true);
  }

  closeScheduleModal(): void {
    this.showScheduleModal.set(false);
  }

  saveSchedule(): void {
    const email = (this.scheduleEmail() || '').trim();
    if (!email) {
      this.toast.warning('Please enter a destination email address.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      this.toast.warning('Please enter a valid email address.');
      return;
    }

    const freq = this.scheduleFrequency();
    const date = this.scheduleDate();
    const tabName =
      this.activeTab === 'stock'
        ? 'Stock Valuation'
        : this.activeTab === 'issuance'
          ? 'Material Issuance'
          : 'Goods Receiving';

    const scheduleConfig = {
      report: tabName,
      tab: this.activeTab,
      frequency: freq,
      recipient: email,
      startDate: date,
      scheduledAt: new Date().toISOString(),
    };

    try {
      localStorage.setItem(`pas_scheduled_report_${this.activeTab}`, JSON.stringify(scheduleConfig));
    } catch {
      // LocalStorage fallback
    }

    this.toast.success(`${tabName} report scheduled (${freq}) for ${email}!`);
    this.closeScheduleModal();
  }


  private loadAllData(): void {
    this.isLoading.set(true);
    this.reportGenerated.set(false);
    this.loadError.set('');

    forkJoin({
      valuation: this.reportsService.getInventoryValuation({ asOfDate: this.endDate() }).pipe(
        map((r) => r.data ?? null),
        catchError(() => of(null)),
      ),
      movement: this.reportsService.getStockMovement({ fromDate: this.startDate(), toDate: this.endDate() }).pipe(
        map((r) => r.data ?? null),
        catchError(() => of(null)),
      ),
      warehouses: this.warehousesService.getAll().pipe(
        map((r) => r.data ?? []),
        catchError(() => of([] as WarehouseDto[])),
      ),
      sivs: this.crossRoleService.getAllSIVs().pipe(
        catchError(() => of([] as FlowSIV[])),
      ),
           grns: this.receivingNotesService.getAll({ pageSize: 100 }).pipe(
        catchError(() => of({ data: [] })),
      ),
      users: this.usersService.getAll().pipe(
        map((res: any) => {
          const payload = res?.data ?? res;
          const userList: any[] = Array.isArray(payload)
            ? payload
            : (Array.isArray(payload?.items) ? payload.items : []);

          return userList
            .map((u: any) => u.employeeName || u.fullName || u.username || u.email || '')
            .filter((name: string) => name.length > 0);
        }),
        catchError(() => of([] as string[]))
      ),
      requests: this.crossRoleService.getAllRequests().pipe(
        map((reqs) => reqs.map((r) => r.requesterName).filter((name) => !!name)),
        catchError(() => of([] as string[]))
      ),
    }).subscribe({
      next: ({ valuation, movement, warehouses, sivs, grns, users, requests }) => {
        this.valuationItems.set((valuation?.items ?? []).map((item) => this.toStockItem(item)));
        this.movementReport.set(movement);
        this.warehouses.set(warehouses);

        const combinedUsers = [...new Set([...(users || []), ...(requests || [])])];
        this.dbUsers.set(combinedUsers);

        // Map live SIVs
        const realIssuances: IssuanceRecord[] = (sivs ?? []).map((s) => ({
          date: s.issueDate ? new Date(s.issueDate).toLocaleDateString() : 'N/A',
          sivNumber: s.sivNumber || 'N/A',
          requester: s.requesterName || 'N/A',
          department: s.department || 'N/A',
          item: (s.items && s.items.length > 0) ? s.items[0].itemName : 'Multiple Items',
          quantity: s.totalItems || (s.items ? s.items.reduce((sum, it) => sum + (it.quantity || 0), 0) : 0),
          value: 0
        }));
        this.issuances.set(realIssuances);

        // Map live GRNs
        const grnPayload = (grns as any)?.data ?? grns;
        const rawGrnItems: any[] = Array.isArray(grnPayload)
          ? grnPayload
          : (Array.isArray(grnPayload?.items) ? grnPayload.items : []);

        const realReceivings: ReceivingRecord[] = rawGrnItems.map((r: any) => {
          const rawQty = Number(r.totalQuantity || r.itemCount || 0);
          const rawVal = Number(r.totalValue || 0);
          const rawStatus = r.status || (r.hasInspection ? 'Approved' : 'PendingInspection');

          const record: ReceivingRecord = {
            id: r.id,
            date: r.receivedDate ? new Date(r.receivedDate).toLocaleDateString() : 'N/A',
            grnNumber: r.grnNumber || 'GRN-N/A',
            supplier: r.supplierName || 'Unknown Supplier',
            items: r.itemCount || (rawQty > 0 ? 1 : 0),
            quantity: rawQty,
            value: rawVal > 0 ? rawVal : (rawQty > 0 ? rawQty * 100 : 0),
            status: rawStatus
          };

          if ((record.quantity === 0 || record.value === 0) && r.id) {
            this.receivingNotesService.getById(r.id).subscribe({
              next: (detailRes: any) => {
                const detail = detailRes?.data ?? detailRes;
                const detailItems = detail?.items || [];
                if (detailItems.length > 0) {
                  const totalQty = detailItems.reduce((acc: number, item: any) => acc + (Number(item.receivedQuantity) || 0), 0);
                  const totalVal = detailItems.reduce((acc: number, item: any) => acc + ((Number(item.receivedQuantity) || 0) * (Number(item.unitPrice) || 100)), 0);

                  this.receivings.update(list => list.map(rec =>
                    rec.grnNumber === record.grnNumber
                      ? {
                        ...rec,
                        items: detailItems.length,
                        quantity: totalQty,
                        value: totalVal > 0 ? totalVal : totalQty * 100
                      }
                      : rec
                  ));
                }
              }
            });
          }

          return record;
        });

        this.receivings.set(realReceivings);

        this.reportGenerated.set(true);
        this.lastRunTime.set(new Date());
        this.isLoading.set(false);
      },
      error: () => {
        this.valuationItems.set([]);
        this.movementReport.set(null);
        this.warehouses.set([]);
        this.issuances.set([]);
        this.receivings.set([]);
        this.dbUsers.set([]);
        this.reportGenerated.set(true);
        this.lastRunTime.set(new Date());
        this.isLoading.set(false);
      }
    });
  }

  private toStockItem(item: InventoryValuationItemDto): StockItem {
    const warehouseNames = this.uniqueSorted(
      (item.locations ?? []).map((l) => l.warehouseName?.trim() || '').filter((n) => n.length > 0),
    );
    const qty = item.currentQuantity ?? 0;
    const min = item.minStockLevel ?? 0;
    return {
      id: item.itemId,
      sku: item.sku?.trim() || 'N/A',
      name: item.itemName?.trim() || 'Unknown Item',
      category: item.categoryName?.trim() || 'Uncategorized',
      warehouse: warehouseNames.length > 1 ? `${warehouseNames[0]} +${warehouseNames.length - 1}` : warehouseNames[0] || 'N/A',
      warehouseNames: warehouseNames.length > 0 ? warehouseNames : ['N/A'],
      quantity: qty,
      unitPrice: item.averageCost ?? 0,
      total: item.totalValue ?? 0,
      status: qty <= 0 ? 'Out of Stock' : qty <= min ? 'Low Stock' : 'In Stock',
    };
  }

  private toTrendBars(dailyTrend: MovementTrendDto[]): TrendBar[] {
    if (dailyTrend.length === 0) return [];
    const trend = dailyTrend.slice(-8);
    const max = Math.max(...trend.map((e) => Math.max(e.inbound + e.outbound, Math.abs(e.net), 1)), 1);
    return trend.map((e, i) => ({
      label: this.formatTrendLabel(e.date) || this.getMonthName(i + 1),
      height: this.scaleHeight(e.inbound + e.outbound, max),
      value: e.inbound + e.outbound,
    }));
  }

  private formatTrendLabel(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  private scaleHeight(value: number, maxValue: number): number {
    if (value <= 0 || maxValue <= 0) return 8;
    return Math.max(8, Math.round((value / maxValue) * 120));
  }

  private todayIsoDate(): string {
    return new Date().toISOString().split('T')[0];
  }

  private daysAgoIsoDate(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toISOString().split('T')[0];
  }

  private uniqueSorted(values: string[]): string[] {
    return [...new Set(values.filter((v) => v.trim().length > 0))].sort((a, b) => a.localeCompare(b));
  }
}
