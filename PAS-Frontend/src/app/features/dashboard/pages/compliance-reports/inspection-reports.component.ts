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
import { Subject, Subscription, forkJoin, Observable, of, timer } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';
import {
  InspectionDto,
  InspectionSummaryDto,
  InspectionsService,
  PaginatedInspectionResponse,
} from '../../../../core/services/inspections.service';
import { ApiResponseModel } from '../../../../core/models/api-response.model';
import {
  downloadReportPdf,
  downloadTabularReportPdf,
  exportReportCsv,
  ReportDetailRow,
} from './report-actions.util';
import {
  ComplianceReportSummaryCardsComponent,
  ReportSummaryCard,
} from './shared/compliance-report-summary-cards.component';
import {
  ComplianceReportFiltersComponent,
  ReportStatusOption,
} from './shared/compliance-report-filters.component';
import { ComplianceReportPaginationComponent } from './shared/compliance-report-pagination.component';

export type InspectionStatusFilter = 'All' | 'Passed' | 'Failed';

export interface InspectionReportItemRow {
  readonly itemName: string;
  readonly sku: string;
  readonly inspectedQuantity: number;
  readonly acceptedQuantity: number;
  readonly rejectedQuantity: number;
  readonly isPassed: boolean;
}

export interface InspectionReportRow {
  readonly id: string;
  readonly inspectionNumber: string;
  readonly receivingNoteNumber: string;
  readonly supplierName: string;
  readonly inspector: string;
  readonly inspectionDate: string;
  readonly status: 'Passed' | 'Failed';
  readonly itemsInspected: number;
  readonly itemsPassed: number;
  readonly itemsFailed: number;
  readonly notes: string;
  readonly itemResults: readonly InspectionReportItemRow[];
}

interface InspectionQueryFilters {
  readonly isPassed?: boolean;
  readonly fromDate?: string;
  readonly toDate?: string;
  readonly searchTerm?: string;
}

@Component({
  selector: 'app-inspection-reports',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onEscapeKey()',
  },
  imports: [
    ComplianceReportSummaryCardsComponent,
    ComplianceReportFiltersComponent,
    ComplianceReportPaginationComponent,
  ],
  templateUrl: './inspection-reports.component.html',
  styleUrls: ['./inspection-reports.component.scss'],
})
export class InspectionReportsComponent implements OnInit {
  private readonly inspectionsService = inject(InspectionsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly statusOptions: readonly ReportStatusOption[] = [
    { value: 'All', label: 'All' },
    { value: 'Passed', label: 'Passed' },
    { value: 'Failed', label: 'Failed' },
  ];

  // Filters & pagination state
  readonly selectedStatus = signal<InspectionStatusFilter>('All');
  readonly fromDate = signal<string>('');
  readonly toDate = signal<string>('');
  readonly searchTerm = signal<string>('');
  readonly currentPage = signal<number>(1);
  readonly pageSize = signal<number>(10);

  // Data state
  readonly rows = signal<readonly InspectionReportRow[]>([]);
  readonly summary = signal<InspectionSummaryDto | null>(null);
  readonly totalCount = signal<number>(0);
  readonly totalPages = signal<number>(0);
  readonly hasPreviousPage = signal<boolean>(false);
  readonly hasNextPage = signal<boolean>(false);

  // UI states
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);
  readonly exportingFormat = signal<'csv' | 'pdf' | null>(null);
  readonly exportError = signal<string | null>(null);

  // Detail modal state
  readonly activeDetail = signal<InspectionReportRow | null>(null);
  readonly detailLoading = signal<boolean>(false);
  readonly detailError = signal<string | null>(null);
  readonly singlePdfDownloading = signal<boolean>(false);
  private activeDetailId: string | null = null;
  private detailSubscription?: Subscription;

  // Reactive search & load triggers
  private readonly searchAction$ = new Subject<{ term: string; immediate: boolean }>();
  private lastExecutedSearch = '';
  private readonly loadTrigger$ = new Subject<void>();

  readonly dateRangeInvalid = computed(() => {
    const from = this.fromDate();
    const to = this.toDate();
    return Boolean(from && to && from > to);
  });

  readonly hasActiveFilters = computed(
    () =>
      this.selectedStatus() !== 'All' ||
      this.fromDate().length > 0 ||
      this.toDate().length > 0 ||
      this.searchTerm().trim().length > 0,
  );

  readonly summaryCards = computed<readonly ReportSummaryCard[]>(() => {
    const s = this.summary();
    return [
      {
        label: 'Total Inspections',
        value: s ? s.totalCount : '—',
        note: 'All matching records',
        tone: 'neutral',
      },
      {
        label: 'Passed',
        value: s ? s.passedCount : '—',
        note: 'Approved consignments',
        tone: 'success',
      },
      {
        label: 'Failed',
        value: s ? s.failedCount : '—',
        note: 'Deviations / rejected units',
        tone: 'danger',
      },
    ];
  });

  readonly canExport = computed(
    () =>
      !this.loading() &&
      !this.dateRangeInvalid() &&
      this.exportingFormat() === null &&
      (this.summary()?.totalCount ?? this.totalCount()) > 0,
  );

  ngOnInit(): void {
    this.setupReactivePipelines();
    this.triggerLoad();
  }

  onStatusChange(status: string): void {
    const next: InspectionStatusFilter =
      status === 'Passed' || status === 'Failed' ? status : 'All';
    if (this.selectedStatus() === next) return;
    this.selectedStatus.set(next);
    this.currentPage.set(1);
    this.triggerLoad();
  }

  onFromDateChange(value: string): void {
    this.fromDate.set(value);
    this.currentPage.set(1);
    if (!this.dateRangeInvalid()) {
      this.triggerLoad();
    }
  }

  onToDateChange(value: string): void {
    this.toDate.set(value);
    this.currentPage.set(1);
    if (!this.dateRangeInvalid()) {
      this.triggerLoad();
    }
  }

  onSearchChange(term: string): void {
    this.searchTerm.set(term);
    this.searchAction$.next({ term, immediate: term.length === 0 });
  }

  resetFilters(): void {
    this.selectedStatus.set('All');
    this.fromDate.set('');
    this.toDate.set('');
    this.searchTerm.set('');
    this.lastExecutedSearch = '';
    this.currentPage.set(1);
    this.exportError.set(null);
    this.triggerLoad();
  }

  onPageChange(page: number): void {
    if (page < 1 || (this.totalPages() > 0 && page > this.totalPages())) return;
    this.currentPage.set(page);
    this.triggerLoad();
  }

  triggerLoad(): void {
    if (this.dateRangeInvalid()) {
      return;
    }
    this.loadTrigger$.next();
  }

  openDetail(row: InspectionReportRow): void {
    this.activeDetailId = row.id;
    this.activeDetail.set(row);
    this.detailLoading.set(true);
    this.detailError.set(null);

    this.detailSubscription?.unsubscribe();
    this.detailSubscription = this.inspectionsService.getById(row.id).subscribe({
      next: (res) => {
        if (this.activeDetailId !== row.id || !this.activeDetail()) return;
        if (res && res.success && res.data) {
          this.activeDetail.set(this.mapRow(res.data));
          this.detailLoading.set(false);
          this.detailError.set(null);
        } else {
          this.detailError.set(res?.message || 'Failed to load inspection details.');
          this.detailLoading.set(false);
        }
      },
      error: (err) => {
        if (this.activeDetailId !== row.id || !this.activeDetail()) return;
        this.detailError.set(
          this.extractErrorMessage(err, 'Failed to load inspection details.', 'detail'),
        );
        this.detailLoading.set(false);
      },
    });
  }

  retryDetail(): void {
    const current = this.activeDetail();
    if (current) {
      this.openDetail(current);
    }
  }

  closeDetail(): void {
    this.detailSubscription?.unsubscribe();
    this.activeDetailId = null;
    this.activeDetail.set(null);
    this.detailLoading.set(false);
    this.detailError.set(null);
  }

  onEscapeKey(): void {
    if (this.activeDetail()) {
      this.closeDetail();
    }
  }

  async downloadSinglePdf(row: InspectionReportRow): Promise<void> {
    if (this.singlePdfDownloading()) return;
    this.singlePdfDownloading.set(true);
    try {
      const details: ReportDetailRow[] = [
        { label: 'Inspection Ref', value: row.inspectionNumber },
        { label: 'GRN Number', value: row.receivingNoteNumber },
        { label: 'Supplier', value: row.supplierName },
        { label: 'Inspector', value: row.inspector },
        { label: 'Inspection Date (EAT)', value: row.inspectionDate },
        { label: 'Status', value: row.status },
        { label: 'Inspected Units', value: row.itemsInspected },
        { label: 'Accepted Units', value: row.itemsPassed },
        { label: 'Rejected Units', value: row.itemsFailed },
        { label: 'Deviation Notes', value: row.notes },
      ];
      await downloadReportPdf('Inspection Report', row.inspectionNumber, details);
    } finally {
      this.singlePdfDownloading.set(false);
    }
  }

  exportCsv(): void {
    if (!this.canExport()) return;
    this.exportError.set(null);
    this.exportingFormat.set('csv');

    this.fetchAllFilteredRows()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (allRows) => {
          this.exportingFormat.set(null);
          if (allRows.length === 0) {
            this.exportError.set('No inspection records available to export.');
            return;
          }

          const headers = [
            'Inspection Ref',
            'GRN Number',
            'Supplier',
            'Inspector',
            'Inspection Date (EAT)',
            'Inspected Qty',
            'Accepted Qty',
            'Rejected Qty',
            'Status',
            'Deviation Notes',
          ];

          const dataRows = allRows.map((r) => [
            r.inspectionNumber,
            r.receivingNoteNumber,
            r.supplierName,
            r.inspector,
            r.inspectionDate,
            r.itemsInspected,
            r.itemsPassed,
            r.itemsFailed,
            r.status,
            r.notes,
          ]);

          exportReportCsv(`inspection-report-${this.todayEatDate()}`, headers, dataRows);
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
    if (!this.canExport()) return;
    this.exportError.set(null);
    this.exportingFormat.set('pdf');

    const filters = this.buildQueryFilters();
    forkJoin({
      summaryRes: this.inspectionsService.getSummary(filters),
      allRows: this.fetchAllFilteredRows(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: async ({ summaryRes, allRows }) => {
          try {
            if (allRows.length === 0) {
              this.exportError.set('No inspection records available to export.');
              return;
            }

            const s = summaryRes?.success && summaryRes.data ? summaryRes.data : this.summary();
            const summaryRows: ReportDetailRow[] = s
              ? [
                  { label: 'Total', value: s.totalCount },
                  { label: 'Passed', value: s.passedCount },
                  { label: 'Failed', value: s.failedCount },
                ]
              : [];

            await downloadTabularReportPdf({
              title: 'Compliance Inspection Report',
              subtitle: `Exported ${allRows.length} record(s)`,
              fileBaseName: `inspection-report-${this.todayEatDate()}`,
              filterNotes: this.buildFilterNotes(),
              summaryRows,
              headers: [
                'Ref',
                'GRN #',
                'Supplier',
                'Inspector',
                'Date (EAT)',
                'Inspected',
                'Accepted',
                'Rejected',
                'Status',
              ],
              rows: allRows.map((r) => [
                r.inspectionNumber,
                r.receivingNoteNumber,
                r.supplierName,
                r.inspector,
                r.inspectionDate,
                r.itemsInspected,
                r.itemsPassed,
                r.itemsFailed,
                r.status,
              ]),
            });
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

  private setupReactivePipelines(): void {
    this.searchAction$
      .pipe(
        switchMap(({ term, immediate }) =>
          immediate ? of(term) : timer(300).pipe(map(() => term)),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((term) => {
        const normalized = term.trim();
        if (normalized !== this.lastExecutedSearch) {
          this.lastExecutedSearch = normalized;
          this.currentPage.set(1);
          this.triggerLoad();
        }
      });

    this.loadTrigger$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(() => {
          const filters = this.buildQueryFilters();
          return forkJoin({
            list: this.inspectionsService.getAll({
              ...filters,
              pageNumber: this.currentPage(),
              pageSize: this.pageSize(),
            }),
            summary: this.inspectionsService.getSummary(filters),
          }).pipe(
            catchError((err) => {
              this.error.set(
                this.extractErrorMessage(err, 'Failed to load inspection report data.'),
              );
              this.rows.set([]);
              this.summary.set(null);
              this.totalCount.set(0);
              this.totalPages.set(0);
              this.hasPreviousPage.set(false);
              this.hasNextPage.set(false);
              this.loading.set(false);
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        if (!res) return;

        const { list, summary } = res;
        if (list?.success && list.data && summary?.success && summary.data) {
          this.rows.set((list.data.items ?? []).map((item) => this.mapRow(item)));
          this.totalCount.set(list.data.totalCount ?? 0);
          this.totalPages.set(list.data.totalPages ?? 0);
          this.hasPreviousPage.set(Boolean(list.data.hasPreviousPage));
          this.hasNextPage.set(Boolean(list.data.hasNextPage));
          this.summary.set(summary.data);
          this.error.set(null);
        } else {
          const msg =
            list?.message?.trim() ||
            summary?.message?.trim() ||
            'Failed to load inspection report data.';
          this.error.set(msg);
          this.rows.set([]);
          this.summary.set(null);
          this.totalCount.set(0);
          this.totalPages.set(0);
          this.hasPreviousPage.set(false);
          this.hasNextPage.set(false);
        }

        this.loading.set(false);
      });
  }

  private fetchAllFilteredRows(): Observable<readonly InspectionReportRow[]> {
    const filters = this.buildQueryFilters();
    const totalHint = this.summary()?.totalCount ?? this.totalCount();
    const batchSize = Math.max(totalHint, 100);

    return this.inspectionsService
      .getAll({
        ...filters,
        pageNumber: 1,
        pageSize: batchSize,
      })
      .pipe(
        switchMap((firstRes) => {
          if (!firstRes?.success || !firstRes.data) {
            throw new Error(firstRes?.message || 'Unable to load inspection records for export.');
          }

          const firstItems = firstRes.data.items ?? [];
          const totalPages = firstRes.data.totalPages ?? 1;
          if (totalPages <= 1) {
            return of(firstItems.map((item) => this.mapRow(item)));
          }

          const remainingCalls: Observable<ApiResponseModel<PaginatedInspectionResponse>>[] = [];
          for (let page = 2; page <= totalPages; page++) {
            remainingCalls.push(
              this.inspectionsService.getAll({
                ...filters,
                pageNumber: page,
                pageSize: batchSize,
              }),
            );
          }

          return forkJoin(remainingCalls).pipe(
            map((responses) => {
              const all = [...firstItems];
              for (const r of responses) {
                if (!r?.success || !r.data) {
                  throw new Error(r?.message || 'Incomplete export response from server.');
                }
                all.push(...(r.data.items ?? []));
              }
              return all.map((item) => this.mapRow(item));
            }),
          );
        }),
      );
  }

  private buildQueryFilters(): InspectionQueryFilters {
    const status = this.selectedStatus();
    const isPassed = status === 'Passed' ? true : status === 'Failed' ? false : undefined;
    const fromDate = this.toEatBoundaryIso(this.fromDate(), 'start');
    const toDate = this.toEatBoundaryIso(this.toDate(), 'end');
    const searchTerm = this.searchTerm().trim() || undefined;

    return {
      isPassed,
      fromDate,
      toDate,
      searchTerm,
    };
  }

  private buildFilterNotes(): string[] {
    const notes: string[] = [`Status: ${this.selectedStatus()}`];
    if (this.fromDate()) notes.push(`From: ${this.fromDate()}`);
    if (this.toDate()) notes.push(`To: ${this.toDate()}`);
    if (this.searchTerm().trim()) notes.push(`Search: "${this.searchTerm().trim()}"`);
    return notes;
  }

  private mapRow(record: InspectionDto): InspectionReportRow {
    const rawItems = record.items ?? [];
    const itemsPassed = rawItems.reduce((sum, item) => sum + (item.acceptedQuantity || 0), 0);
    const itemsFailed = rawItems.reduce((sum, item) => sum + (item.rejectedQuantity || 0), 0);
    const calculatedInspected = rawItems.reduce(
      (sum, item) =>
        sum +
        (item.inspectedQuantity ||
          item.receivedQuantity ||
          (item.acceptedQuantity || 0) + (item.rejectedQuantity || 0)),
      0,
    );
    const itemsInspected =
      calculatedInspected > 0
        ? calculatedInspected
        : record.receivedQuantity || itemsPassed + itemsFailed;

    const itemResults: InspectionReportItemRow[] = rawItems.map((item) => ({
      itemName: item.itemName || 'Unnamed Item',
      sku: item.sku || '—',
      acceptedQuantity: item.acceptedQuantity || 0,
      rejectedQuantity: item.rejectedQuantity || 0,
      inspectedQuantity:
        item.inspectedQuantity ||
        (item.acceptedQuantity || 0) + (item.rejectedQuantity || 0),
      isPassed: item.isPassed,
    }));

    return {
      id: record.id,
      inspectionNumber: record.id ? `INS-${record.id.slice(0, 8).toUpperCase()}` : '—',
      receivingNoteNumber:
        record.grnNumber || record.receivingNoteSummary?.grnNumber || record.receivingNoteId || '—',
      supplierName:
        record.supplierName || record.receivingNoteSummary?.supplierName || '—',
      inspector:
        record.inspectorName ||
        (record.inspectorId ? `User (${record.inspectorId.slice(0, 8)})` : '—'),
      inspectionDate: this.toEastAfricaDate(record.inspectionDate),
      status: record.isPassed ? 'Passed' : 'Failed',
      itemsInspected,
      itemsPassed,
      itemsFailed,
      notes: record.deviationNotes?.trim() || 'No deviation notes recorded.',
      itemResults,
    };
  }

  /**
   * Converts YYYY-MM-DD in East Africa Time (UTC+3) to UTC ISO timestamp bounds
   * matching the InspectionDate display timezone.
   */
  private toEatBoundaryIso(dateStr: string, edge: 'start' | 'end'): string | undefined {
    if (!dateStr) return undefined;
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return undefined;

    const eatOffsetMs = 3 * 60 * 60 * 1000;
    const utcMs =
      edge === 'start'
        ? Date.UTC(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0) - eatOffsetMs
        : Date.UTC(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999) - eatOffsetMs;

    return new Date(utcMs).toISOString();
  }

  private toEastAfricaDate(value?: string | Date): string {
    if (!value) return '—';
    try {
      const str = String(value).trim();
      const iso =
        str.endsWith('Z') || str.includes('+') || (str.includes('T') && str.lastIndexOf('-') > 10)
          ? str
          : `${str}Z`;
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return str;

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

  private todayEatDate(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Nairobi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  private extractErrorMessage(
    err: unknown,
    fallback: string,
    context: 'list' | 'detail' = 'list',
  ): string {
    const isDetail = context === 'detail';
    if (err && typeof err === 'object') {
      const errObj = err as Record<string, unknown>;
      const status = typeof errObj['status'] === 'number' ? errObj['status'] : undefined;

      if (status === 401) return 'Session expired. Please log in again.';
      if (status === 403) {
        return isDetail
          ? 'You do not have permission to view inspection details.'
          : 'You do not have permission to view inspection reports.';
      }
      if (status === 404 && isDetail) {
        return 'The requested inspection record was not found.';
      }
      if (status === 0) {
        return isDetail
          ? 'Unable to connect to the server while loading inspection details.'
          : 'Unable to connect to the server. Please check your connection.';
      }
      if (status && status >= 500) {
        return isDetail
          ? 'Server error occurred while loading inspection details. Please try again.'
          : 'Server error occurred while loading inspection reports.';
      }

      const rawBody = errObj['error'];
      if (typeof rawBody === 'string' && rawBody.trim() && !rawBody.startsWith('Http failure')) {
        return rawBody.trim();
      }
      if (rawBody && typeof rawBody === 'object') {
        const body = rawBody as Record<string, unknown>;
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
