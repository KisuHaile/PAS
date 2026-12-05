import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subject, of } from 'rxjs';
import { catchError, switchMap, tap } from 'rxjs/operators';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, PieChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { ApiService } from '../../../../core/services/api.service';
import {
  ComplianceReportSummaryCardsComponent,
  ReportSummaryCard,
} from './shared/compliance-report-summary-cards.component';
import { ComplianceReportPaginationComponent } from './shared/compliance-report-pagination.component';

echarts.use([
  PieChart,
  BarChart,
  TooltipComponent,
  LegendComponent,
  GridComponent,
  CanvasRenderer,
]);

export type AuditReportPeriod =
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year'
  | 'custom';

export interface AuditMonthlyCountDto {
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly completedCount: number;
}

export interface AuditFindingDto {
  readonly auditId: string;
  readonly reference: string;
  readonly title: string;
  readonly scope: string;
  readonly leadAuditorName: string;
  readonly plannedStartDate: string;
  readonly completedDate: string;
  readonly findings: string;
}

export interface PaginatedAuditFindingsDto {
  readonly items: readonly AuditFindingDto[];
  readonly pageNumber: number;
  readonly totalPages: number;
  readonly totalCount: number;
  readonly hasPreviousPage: boolean;
  readonly hasNextPage: boolean;
}

export interface ComplianceAuditReportDto {
  readonly period: string;
  readonly periodLabel: string;
  readonly fromDateEat: string;
  readonly toDateEat: string;
  readonly generatedAtUtc: string;
  readonly totalCount: number;
  readonly plannedCount: number;
  readonly inProgressCount: number;
  readonly completedCount: number;
  readonly stillOpenCount: number;
  readonly completedByMonth: readonly AuditMonthlyCountDto[];
  readonly findings: PaginatedAuditFindingsDto;
}

export interface ComplianceAuditReportItemDto {
  readonly id: string;
  readonly reference: string;
  readonly title: string;
  readonly scope: string;
  readonly status: 'Planned' | 'In Progress' | 'Completed';
  readonly leadAuditorName: string;
  readonly effectiveDate: string;
  readonly plannedStartDate: string;
  readonly completedDate?: string | null;
  readonly createdAt: string;
  readonly findings?: string | null;
}

export interface ComplianceAuditReportExportDto {
  readonly period: string;
  readonly periodLabel: string;
  readonly fromDateEat: string;
  readonly toDateEat: string;
  readonly generatedAtUtc: string;
  readonly totalCount: number;
  readonly plannedCount: number;
  readonly inProgressCount: number;
  readonly completedCount: number;
  readonly stillOpenCount: number;
  readonly audits: readonly ComplianceAuditReportItemDto[];
  readonly findings: readonly AuditFindingDto[];
}

interface PeriodOption {
  readonly value: AuditReportPeriod;
  readonly label: string;
}

@Component({
  selector: 'app-audit-reports',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    NgxEchartsDirective,
    ComplianceReportSummaryCardsComponent,
    ComplianceReportPaginationComponent,
  ],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './audit-reports.component.html',
  styleUrls: ['./audit-reports.component.scss'],
})
export class AuditReportsComponent implements OnInit {
  private readonly apiService = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly periodOptions: readonly PeriodOption[] = [
    { value: 'this_month', label: 'This month' },
    { value: 'last_month', label: 'Last month' },
    { value: 'this_quarter', label: 'This quarter' },
    { value: 'this_year', label: 'This year' },
    { value: 'custom', label: 'Custom range' },
  ];

  // Period & pagination state
  readonly selectedPeriod = signal<AuditReportPeriod>('this_month');
  readonly customFromDate = signal<string>('');
  readonly customToDate = signal<string>('');
  readonly currentPage = signal<number>(1);
  readonly pageSize = signal<number>(10);

  // Report data & UI state
  readonly report = signal<ComplianceAuditReportDto | null>(null);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);
  readonly exportingFormat = signal<'csv' | 'pdf' | null>(null);
  readonly exportError = signal<string | null>(null);
  readonly isDarkTheme = signal<boolean>(this.readDarkThemeState());

  private readonly loadTrigger$ = new Subject<void>();

  readonly customRangeValidationError = computed<string | null>(() => {
    if (this.selectedPeriod() !== 'custom') {
      return null;
    }
    const from = this.customFromDate().trim();
    const to = this.customToDate().trim();
    if (!from || !to) {
      return 'Select both "From" and "To" dates to view a custom range.';
    }
    if (from > to) {
      return '"From" date must be on or before "To" date.';
    }
    return null;
  });

  readonly isCustomRangeInvalid = computed(() => this.customRangeValidationError() !== null);

  readonly hasData = computed(() => (this.report()?.totalCount ?? 0) > 0);

  readonly canExport = computed(
    () =>
      !this.loading() &&
      !this.isCustomRangeInvalid() &&
      this.exportingFormat() === null &&
      this.hasData(),
  );

  readonly activePeriodSummary = computed<string>(() => {
    const r = this.report();
    if (!r) {
      return 'East Africa Time (UTC+3)';
    }
    return `${r.periodLabel}: ${r.fromDateEat} to ${r.toDateEat} (EAT, UTC+3)`;
  });

  readonly summaryCards = computed<readonly ReportSummaryCard[]>(() => {
    const r = this.report();
    if (!r) {
      return [
        { label: 'Total', value: '—', note: 'Audits in period', tone: 'neutral' },
        { label: 'Completed', value: '—', note: 'By completion date', tone: 'success' },
        { label: 'Still Open', value: '—', note: 'Planned + In Progress', tone: 'warning' },
      ];
    }
    return [
      {
        label: 'Total',
        value: r.totalCount,
        note: `${r.fromDateEat} to ${r.toDateEat} (EAT)`,
        tone: 'neutral',
      },
      {
        label: 'Completed',
        value: r.completedCount,
        note: 'Counted by completion date',
        tone: 'success',
      },
      {
        label: 'Still Open',
        value: r.stillOpenCount,
        note: `Planned: ${r.plannedCount} · In Progress: ${r.inProgressCount}`,
        tone: 'warning',
      },
    ];
  });

  readonly statusBreakdownItems = computed(() => {
    const r = this.report();
    if (!r || r.totalCount === 0) {
      return [];
    }
    const total = r.totalCount;
    const pct = (count: number) => Math.round((count / total) * 100);
    return [
      {
        key: 'planned',
        label: 'Planned',
        count: r.plannedCount,
        percent: pct(r.plannedCount),
      },
      {
        key: 'in-progress',
        label: 'In Progress',
        count: r.inProgressCount,
        percent: pct(r.inProgressCount),
      },
      {
        key: 'completed',
        label: 'Completed',
        count: r.completedCount,
        percent: pct(r.completedCount),
      },
    ];
  });

  readonly donutChartOptions = computed<Record<string, unknown>>(() => {
    const r = this.report();
    if (!r || r.totalCount === 0) {
      return {};
    }

    const dark = this.isDarkTheme();
    const textColor = dark ? '#e2e8f0' : '#1e293b';
    const mutedColor = dark ? '#94a3b8' : '#475569';
    const borderColor = dark ? '#111111' : '#ffffff';
    const tooltipBg = dark ? '#1e293b' : '#ffffff';
    const tooltipBorder = dark ? '#334155' : '#cbd5e1';

    const seriesData = [
      {
        name: 'Planned',
        value: r.plannedCount,
        itemStyle: { color: dark ? '#60a5fa' : '#3b82f6' },
      },
      {
        name: 'In Progress',
        value: r.inProgressCount,
        itemStyle: { color: dark ? '#fbbf24' : '#f59e0b' },
      },
      {
        name: 'Completed',
        value: r.completedCount,
        itemStyle: { color: dark ? '#34d399' : '#10b981' },
      },
    ];

    return {
      tooltip: {
        trigger: 'item',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: textColor },
        formatter: (p: { name: string; value: number; percent: number }) =>
          `<strong>${p.name}</strong><br/>${p.value} audit${p.value === 1 ? '' : 's'} (${p.percent}%)`,
      },
      legend: {
        bottom: 0,
        left: 'center',
        textStyle: { color: mutedColor, fontSize: 12, fontWeight: 600 },
        formatter: (name: string) => {
          const item = seriesData.find((d) => d.name === name);
          return item ? `${name} (${item.value})` : name;
        },
      },
      series: [
        {
          name: 'Audit Status',
          type: 'pie',
          radius: ['46%', '70%'],
          center: ['50%', '43%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 6,
            borderColor,
            borderWidth: 2,
          },
          label: {
            show: true,
            color: textColor,
            fontSize: 12,
            fontWeight: 600,
            formatter: '{b}: {c} ({d}%)',
          },
          labelLine: {
            length: 12,
            length2: 10,
            lineStyle: { color: mutedColor },
          },
          data: seriesData,
        },
      ],
    };
  });

  readonly barChartOptions = computed<Record<string, unknown>>(() => {
    const r = this.report();
    if (!r || r.completedCount === 0 || r.completedByMonth.length === 0) {
      return {};
    }

    const dark = this.isDarkTheme();
    const textColor = dark ? '#e2e8f0' : '#1e293b';
    const mutedColor = dark ? '#94a3b8' : '#475569';
    const splitLineColor = dark ? '#273244' : '#e2e8f0';
    const tooltipBg = dark ? '#1e293b' : '#ffffff';
    const tooltipBorder = dark ? '#334155' : '#cbd5e1';
    const barColor = dark ? '#34d399' : '#059669';

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: textColor },
        formatter: (params: Array<{ name: string; value: number }>) => {
          const item = params[0];
          if (!item) return '';
          return `<strong>${item.name}</strong><br/>Completed: <strong>${item.value}</strong>`;
        },
      },
      grid: {
        left: '4%',
        right: '4%',
        top: 28,
        bottom: 16,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: r.completedByMonth.map((m) => m.monthLabel),
        axisLabel: {
          color: mutedColor,
          fontSize: 11,
          fontWeight: 600,
        },
        axisLine: { lineStyle: { color: splitLineColor } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        name: 'Completed',
        nameTextStyle: { color: mutedColor, fontSize: 11, fontWeight: 600 },
        axisLabel: { color: mutedColor, fontSize: 11 },
        splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
      },
      series: [
        {
          name: 'Completed Audits',
          type: 'bar',
          barMaxWidth: 42,
          data: r.completedByMonth.map((m) => m.completedCount),
          itemStyle: {
            color: barColor,
            borderRadius: [6, 6, 0, 0],
          },
          label: {
            show: true,
            position: 'top',
            color: textColor,
            fontSize: 12,
            fontWeight: 700,
          },
        },
      ],
    };
  });

  readonly findingsItems = computed(() => this.report()?.findings.items ?? []);
  readonly findingsTotalCount = computed(() => this.report()?.findings.totalCount ?? 0);
  readonly findingsTotalPages = computed(() => this.report()?.findings.totalPages ?? 0);
  readonly findingsHasPrevious = computed(() => Boolean(this.report()?.findings.hasPreviousPage));
  readonly findingsHasNext = computed(() => Boolean(this.report()?.findings.hasNextPage));

  ngOnInit(): void {
    this.observeThemeChanges();
    this.setupLoadPipeline();
    this.triggerLoad();
  }

  onPeriodChange(period: AuditReportPeriod): void {
    if (this.selectedPeriod() === period) {
      return;
    }

    this.selectedPeriod.set(period);
    this.currentPage.set(1);
    this.exportError.set(null);

    if (period === 'custom') {
      const currentReport = this.report();
      if (!this.customFromDate() || !this.customToDate()) {
        if (currentReport) {
          this.customFromDate.set(currentReport.fromDateEat);
          this.customToDate.set(currentReport.toDateEat);
        } else {
          const monthBounds = this.currentEatMonthBounds();
          this.customFromDate.set(monthBounds.from);
          this.customToDate.set(monthBounds.to);
        }
      }
    }

    if (!this.isCustomRangeInvalid()) {
      this.triggerLoad();
    }
  }

  onCustomFromChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.customFromDate.set(value);
    this.currentPage.set(1);
    this.exportError.set(null);
    if (!this.isCustomRangeInvalid()) {
      this.triggerLoad();
    }
  }

  onCustomToChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.customToDate.set(value);
    this.currentPage.set(1);
    this.exportError.set(null);
    if (!this.isCustomRangeInvalid()) {
      this.triggerLoad();
    }
  }

  resetToDefaultPeriod(): void {
    this.selectedPeriod.set('this_month');
    this.customFromDate.set('');
    this.customToDate.set('');
    this.currentPage.set(1);
    this.exportError.set(null);
    this.triggerLoad();
  }

  onPageChange(page: number): void {
    const totalPages = this.findingsTotalPages();
    if (page < 1 || (totalPages > 0 && page > totalPages)) {
      return;
    }
    this.currentPage.set(page);
    this.triggerLoad();
  }

  triggerLoad(): void {
    if (this.isCustomRangeInvalid()) {
      return;
    }
    this.loadTrigger$.next();
  }

  exportCsv(): void {
    if (!this.canExport()) {
      return;
    }

    this.exportError.set(null);
    this.exportingFormat.set('csv');

    this.apiService
      .get<ComplianceAuditReportExportDto>('Audits/report/export', this.buildPeriodParams())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.exportingFormat.set(null);
          if (!res?.success || !res.data) {
            this.exportError.set(res?.message || 'Failed to export audit report CSV.');
            return;
          }

          if (res.data.totalCount === 0) {
            this.exportError.set('No compliance audits found for the selected period to export.');
            return;
          }

          this.downloadAuditReportCsv(res.data);
        },
        error: (err) => {
          this.exportingFormat.set(null);
          this.exportError.set(
            this.extractErrorMessage(err, 'Failed to export CSV report. Please try again.'),
          );
        },
      });
  }

  exportPdf(): void {
    if (!this.canExport()) {
      return;
    }

    this.exportError.set(null);
    this.exportingFormat.set('pdf');

    this.apiService
      .get<ComplianceAuditReportExportDto>('Audits/report/export', this.buildPeriodParams())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: async (res) => {
          try {
            if (!res?.success || !res.data) {
              this.exportError.set(res?.message || 'Failed to export audit report PDF.');
              return;
            }

            if (res.data.totalCount === 0) {
              this.exportError.set('No compliance audits found for the selected period to export.');
              return;
            }

            await this.downloadAuditReportPdf(res.data);
          } catch {
            this.exportError.set('Failed to generate PDF report. Please try again.');
          } finally {
            this.exportingFormat.set(null);
          }
        },
        error: (err) => {
          this.exportingFormat.set(null);
          this.exportError.set(
            this.extractErrorMessage(err, 'Failed to export PDF report. Please try again.'),
          );
        },
      });
  }

  formatEatDate(value?: string | null): string {
    if (!value) {
      return '—';
    }
    try {
      const date = this.parseUtcDate(value);
      if (!date) {
        return String(value);
      }
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Nairobi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    } catch {
      return String(value);
    }
  }

  formatEatDateTime(value?: string | null): string {
    if (!value) {
      return '—';
    }
    try {
      const date = this.parseUtcDate(value);
      if (!date) {
        return String(value);
      }
      const datePart = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Nairobi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
      const timePart = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Nairobi',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(date);
      return `${datePart} ${timePart} EAT`;
    } catch {
      return String(value);
    }
  }

  private setupLoadPipeline(): void {
    this.loadTrigger$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(() => {
          const params: Record<string, string | number> = {
            ...this.buildPeriodParams(),
            pageNumber: this.currentPage(),
            pageSize: this.pageSize(),
          };
          return this.apiService.get<ComplianceAuditReportDto>('Audits/report', params).pipe(
            catchError((err) => {
              this.error.set(
                this.extractErrorMessage(err, 'Failed to load audit report data.'),
              );
              this.report.set(null);
              this.loading.set(false);
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        if (!res) {
          return;
        }
        if (res.success && res.data) {
          this.report.set(res.data);
          this.error.set(null);
        } else {
          this.report.set(null);
          this.error.set(res.message?.trim() || 'Failed to load audit report data.');
        }
        this.loading.set(false);
      });
  }

  private buildPeriodParams(): Record<string, string> {
    const period = this.selectedPeriod();
    const params: Record<string, string> = { period };

    if (period === 'custom') {
      const from = this.customFromDate().trim();
      const to = this.customToDate().trim();
      if (from) {
        params['fromDate'] = from;
      }
      if (to) {
        params['toDate'] = to;
      }
    }

    return params;
  }

  private downloadAuditReportCsv(data: ComplianceAuditReportExportDto): void {
    const generatedEat = this.formatEatDateTime(data.generatedAtUtc);
    const periodRange = `${data.fromDateEat} to ${data.toDateEat} (EAT, UTC+3)`;

    const escapeCell = (val: string | number | null | undefined): string => {
      const str = val === null || val === undefined ? '' : String(val);
      return `"${str.replaceAll('"', '""')}"`;
    };
    const row = (...cells: Array<string | number | null | undefined>): string =>
      cells.map(escapeCell).join(',');

    const lines: string[] = [
      row('Report', 'Compliance Audit Report'),
      row('Period', data.periodLabel),
      row('Period Range (EAT)', periodRange),
      row('Generated Date', generatedEat),
      '',
      row('Summary Metric', 'Count'),
      row('Total Audits', data.totalCount),
      row('Completed Audits', data.completedCount),
      row('Still Open Audits', data.stillOpenCount),
      row('Planned Audits', data.plannedCount),
      row('In Progress Audits', data.inProgressCount),
      '',
      row(
        'Audits in Period',
        'Reference',
        'Title',
        'Scope',
        'Status',
        'Lead Auditor',
        'Planned Date (EAT)',
        'Completed Date (EAT)',
        'Findings',
      ),
      ...data.audits.map((a) =>
        row(
          'Audit',
          a.reference,
          a.title,
          a.scope,
          a.status,
          a.leadAuditorName,
          this.formatEatDate(a.plannedStartDate),
          a.completedDate ? this.formatEatDate(a.completedDate) : '—',
          a.findings?.trim() || '—',
        ),
      ),
      '',
      row(
        'Findings (Completed Audits)',
        'Audit Reference',
        'Title',
        'Scope',
        'Lead Auditor',
        'Completed Date (EAT)',
        'Findings',
      ),
      ...(data.findings.length > 0
        ? data.findings.map((f) =>
            row(
              'Finding',
              f.reference,
              f.title,
              f.scope,
              f.leadAuditorName,
              this.formatEatDate(f.completedDate),
              f.findings,
            ),
          )
        : [row('Finding', 'No completed audit findings in this period')]),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-report-${data.fromDateEat}-to-${data.toDateEat}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  private async downloadAuditReportPdf(data: ComplianceAuditReportExportDto): Promise<void> {
    const { jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const doc = new jsPDF({ orientation: 'landscape' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const leftMargin = 14;
    const generatedEat = this.formatEatDateTime(data.generatedAtUtc);

    // Header banner
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 30, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('Compliance Audit Report', leftMargin, 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(
      `Period: ${data.periodLabel} (${data.fromDateEat} to ${data.toDateEat} EAT, UTC+3)   |   Generated: ${generatedEat}`,
      leftMargin,
      22,
    );

    let cursorY = 38;

    // Summary Totals section
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Summary Totals', leftMargin, cursorY);

    autoTable(doc, {
      startY: cursorY + 3,
      head: [['Total Audits', 'Completed', 'Still Open', 'Planned', 'In Progress']],
      body: [[
        String(data.totalCount),
        String(data.completedCount),
        String(data.stillOpenCount),
        String(data.plannedCount),
        String(data.inProgressCount),
      ]],
      styles: { fontSize: 9, cellPadding: 3, textColor: [15, 23, 42] },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
      margin: { left: leftMargin, right: leftMargin },
    });

    cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 18) + 8;

    // Audits in Period table
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`Audits in Period (${data.audits.length})`, leftMargin, cursorY);

    autoTable(doc, {
      startY: cursorY + 3,
      head: [['Reference', 'Title', 'Scope', 'Status', 'Lead Auditor', 'Planned Date (EAT)', 'Completed Date (EAT)', 'Findings']],
      body: data.audits.map((a) => [
        a.reference,
        a.title,
        a.scope,
        a.status,
        a.leadAuditorName,
        this.formatEatDate(a.plannedStartDate),
        a.completedDate ? this.formatEatDate(a.completedDate) : '—',
        a.findings?.trim() || '—',
      ]),
      styles: { fontSize: 8, cellPadding: 2.5, textColor: [15, 23, 42], overflow: 'linebreak' },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: leftMargin, right: leftMargin },
    });

    cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 24) + 8;

    if (cursorY > doc.internal.pageSize.getHeight() - 30) {
      doc.addPage();
      cursorY = 18;
    }

    // Findings from Completed Audits table
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`Findings from Completed Audits (${data.findings.length})`, leftMargin, cursorY);

    if (data.findings.length > 0) {
      autoTable(doc, {
        startY: cursorY + 3,
        head: [['Reference', 'Title', 'Scope', 'Lead Auditor', 'Completed Date (EAT)', 'Findings']],
        body: data.findings.map((f) => [
          f.reference,
          f.title,
          f.scope,
          f.leadAuditorName,
          this.formatEatDate(f.completedDate),
          f.findings,
        ]),
        styles: { fontSize: 8, cellPadding: 2.5, textColor: [15, 23, 42], overflow: 'linebreak' },
        headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: leftMargin, right: leftMargin },
      });
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      doc.text('No completed audit findings recorded in this period.', leftMargin, cursorY + 7);
    }

    doc.save(`audit-report-${data.fromDateEat}-to-${data.toDateEat}.pdf`);
  }

  private parseUtcDate(value: string): Date | null {
    const str = String(value).trim();
    if (!str) {
      return null;
    }
    const iso =
      str.endsWith('Z') || str.includes('+') || (str.includes('T') && str.lastIndexOf('-') > 10)
        ? str
        : `${str}Z`;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private currentEatMonthBounds(): { from: string; to: string } {
    const eatNow = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const year = eatNow.getUTCFullYear();
    const month = eatNow.getUTCMonth();
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const mm = String(month + 1).padStart(2, '0');
    const dd = String(lastDay).padStart(2, '0');
    return {
      from: `${year}-${mm}-01`,
      to: `${year}-${mm}-${dd}`,
    };
  }

  private readDarkThemeState(): boolean {
    if (typeof document === 'undefined') {
      return false;
    }
    return (
      document.body.classList.contains('app-dark') ||
      document.documentElement.classList.contains('dark-theme')
    );
  }

  private observeThemeChanges(): void {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const syncTheme = () => {
      const next = this.readDarkThemeState();
      if (this.isDarkTheme() !== next) {
        this.isDarkTheme.set(next);
      }
    };

    const observer = new MutationObserver(syncTheme);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    this.destroyRef.onDestroy(() => observer.disconnect());
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      const status = typeof e['status'] === 'number' ? e['status'] : undefined;
      if (status === 401) return 'Session expired. Please log in again.';
      if (status === 403) return 'You do not have permission to view compliance audit reports.';
      if (status === 0) return 'Unable to connect to the server. Please check your connection.';
      if (status && status >= 500) return 'Server error occurred while loading the audit report.';

      const rawBody = e['error'];
      if (typeof rawBody === 'string' && rawBody.trim() && !rawBody.startsWith('Http failure')) {
        return rawBody.trim();
      }
      if (rawBody && typeof rawBody === 'object') {
        const body = rawBody as Record<string, unknown>;
        const errorsField = body['Errors'] ?? body['errors'];
        if (Array.isArray(errorsField) && errorsField.length > 0) {
          return errorsField.map((item) => String(item)).join(' ');
        }
        const msg = body['message'] ?? body['Message'] ?? body['title'];
        if (typeof msg === 'string' && msg.trim() && !msg.startsWith('Http failure')) {
          return msg.trim();
        }
      }
      if (err instanceof Error && err.message) {
        return err.message;
      }
    }
    return fallback;
  }
}
