import { Component, OnInit, signal, inject, DestroyRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, Subscription, of, timer } from 'rxjs';
import { switchMap, tap, catchError, map } from 'rxjs/operators';
import { InspectionsService, InspectionDto } from '../../../../core/services/inspections.service';

export interface InspectionItemResult {
  itemName: string;
  sku: string;
  acceptedQuantity: number;
  rejectedQuantity: number;
  inspectedQuantity: number;
  isPassed: boolean;
}

export interface Inspection {
  id: string;
  inspectionNumber: string;
  receivingNoteNumber: string;
  inspectionDate: string;
  inspector: string;
  status: 'Pending' | 'Passed' | 'Failed';
  itemsInspected: number;
  itemsPassed: number;
  itemsFailed: number;
  supplierName: string;
  notes: string;
  itemResults: InspectionItemResult[];
}

@Component({
  selector: 'app-inspections',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './inspections.component.html',
  styleUrls: ['./inspections.component.scss']
})
export class InspectionsComponent implements OnInit {
  private readonly inspectionsService = inject(InspectionsService);
  private readonly destroyRef = inject(DestroyRef);

  // Records list state
  readonly inspections = signal<Inspection[]>([]);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  // Filters & pagination
  readonly statusTabs = ['All', 'Passed', 'Failed'] as const;
  readonly activeStatus = signal<'All' | 'Passed' | 'Failed'>('All');
  readonly searchTerm = signal<string>('');
  readonly currentPage = signal<number>(1);
  readonly pageSize = signal<number>(10);
  readonly totalCount = signal<number>(0);
  readonly totalPages = signal<number>(0);
  readonly hasPreviousPage = signal<boolean>(false);
  readonly hasNextPage = signal<boolean>(false);

  // Modal state
  readonly activeViewInspection = signal<Inspection | null>(null);
  readonly modalLoading = signal<boolean>(false);
  readonly modalError = signal<string | null>(null);
  private activeModalInspectionId: string | null = null;
  private modalSubscription?: Subscription;

  // Download state
  readonly downloadingInspectionId = signal<string | null>(null);
  readonly pdfError = signal<string | null>(null);

  // Reactive pipeline subjects
  // Search action subject handles both debounced keystrokes and immediate clear/cancellation
  private readonly searchAction$ = new Subject<{ term: string; immediate: boolean }>();
  private lastExecutedSearchTerm = '';

  private readonly loadTrigger$ = new Subject<{
    pageNumber: number;
    pageSize: number;
    isPassed?: boolean;
    searchTerm?: string;
  }>();

  ngOnInit(): void {
    this.setupReactivePipeline();
    this.triggerLoad();
  }

  private setupReactivePipeline(): void {
    // Debounce search keystrokes by 300ms; immediate cancel on clear
    this.searchAction$
      .pipe(
        switchMap(({ term, immediate }) =>
          immediate ? of(term) : timer(300).pipe(map(() => term))
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((term) => {
        if (term !== this.lastExecutedSearchTerm) {
          this.lastExecutedSearchTerm = term;
          this.searchTerm.set(term);
          this.currentPage.set(1);
          this.triggerLoad();
        }
      });

    // switchMap cancels in-flight requests on new filter, page, or search emissions
    this.loadTrigger$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap((params) =>
          this.inspectionsService.getAll(params).pipe(
            catchError((err) => {
              // 401, 403, and network errors handled before generic fallback
              this.error.set(this.extractErrorMessage(err));
              this.inspections.set([]);
              this.totalCount.set(0);
              this.totalPages.set(0);
              this.hasPreviousPage.set(false);
              this.hasNextPage.set(false);
              this.loading.set(false);
              // Return of(null) so outer stream remains alive
              return of(null);
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((response) => {
        if (response && response.success && response.data) {
          const rawItems = response.data.items || [];
          this.inspections.set(rawItems.map((r) => this.toInspection(r)));
          this.totalCount.set(response.data.totalCount || 0);
          this.totalPages.set(response.data.totalPages || 0);
          this.hasPreviousPage.set(response.data.hasPreviousPage || false);
          this.hasNextPage.set(response.data.hasNextPage || false);
          this.error.set(null);
        } else if (response !== null) {
          // API returned success: false or no data -> show error with Retry
          const errMsg =
            (response && typeof response.message === 'string' && response.message.trim().length > 0)
              ? response.message
              : 'Failed to load inspection records. Please try again.';
          this.error.set(errMsg);
          this.inspections.set([]);
          this.totalCount.set(0);
          this.totalPages.set(0);
          this.hasPreviousPage.set(false);
          this.hasNextPage.set(false);
        }
        this.loading.set(false);
      });
  }

  triggerLoad(): void {
    const params: {
      pageNumber: number;
      pageSize: number;
      isPassed?: boolean;
      searchTerm?: string;
    } = {
      pageNumber: this.currentPage(),
      pageSize: this.pageSize()
    };

    if (this.activeStatus() === 'Passed') {
      params.isPassed = true;
    } else if (this.activeStatus() === 'Failed') {
      params.isPassed = false;
    }

    const term = this.searchTerm().trim();
    if (term.length > 0) {
      params.searchTerm = term;
    }

    this.loadTrigger$.next(params);
  }

  onStatusTab(status: 'All' | 'Passed' | 'Failed'): void {
    if (this.activeStatus() === status) return;
    this.activeStatus.set(status);
    this.currentPage.set(1);
    this.triggerLoad();
  }

  onSearch(e: Event): void {
    const value = (e.target as HTMLInputElement).value;
    this.searchTerm.set(value);
    this.searchAction$.next({ term: value, immediate: false });
  }

  clearSearch(): void {
    this.searchTerm.set('');
    // Immediately cancels any pending debounced search and loads without search term
    this.searchAction$.next({ term: '', immediate: true });
  }

  goToPage(page: number): void {
    if (page < 1 || (this.totalPages() > 0 && page > this.totalPages())) return;
    this.currentPage.set(page);
    this.triggerLoad();
  }

  hasActiveFilters(): boolean {
    return this.activeStatus() !== 'All' || this.searchTerm().trim().length > 0;
  }

  onView(inspection: Inspection): void {
    this.activeModalInspectionId = inspection.id;
    this.activeViewInspection.set(inspection);
    this.modalLoading.set(true);
    this.modalError.set(null);

    // Cancel any previous modal request in-flight
    this.modalSubscription?.unsubscribe();

    this.modalSubscription = this.inspectionsService.getById(inspection.id).subscribe({
      next: (response) => {
        // Discard late response if modal was closed or a different inspection opened
        if (this.activeModalInspectionId === inspection.id && this.activeViewInspection()) {
          if (response && response.success && response.data) {
            const detail = this.toInspection(response.data);
            this.activeViewInspection.set(detail);
            this.modalLoading.set(false);
            this.modalError.set(null);
          } else {
            // success: false or no data -> show error with Retry
            const errMsg =
              (response && typeof response.message === 'string' && response.message.trim().length > 0)
                ? response.message
                : 'Failed to load inspection details. Please try again.';
            this.modalError.set(errMsg);
            this.modalLoading.set(false);
          }
        }
      },
      error: (err) => {
        if (this.activeModalInspectionId === inspection.id && this.activeViewInspection()) {
          this.modalError.set(this.extractErrorMessage(err));
          this.modalLoading.set(false);
        }
      }
    });
  }

  retryModalDetail(): void {
    const current = this.activeViewInspection();
    if (current) {
      this.onView(current);
    }
  }

  closeModal(): void {
    this.modalSubscription?.unsubscribe();
    this.activeModalInspectionId = null;
    this.activeViewInspection.set(null);
    this.modalLoading.set(false);
    this.modalError.set(null);
  }

  async onDownload(inspection: Inspection): Promise<void> {
    if (this.downloadingInspectionId()) return;

    this.downloadingInspectionId.set(inspection.id);
    this.pdfError.set(null);

    try {
      await this.triggerPdfDownload(inspection);
    } catch {
      this.pdfError.set(`Failed to generate PDF for ${inspection.inspectionNumber}. Please try again.`);
    } finally {
      this.downloadingInspectionId.set(null);
    }
  }

  private toInspection(record: InspectionDto): Inspection {
    const rawItems = record.items || [];
    const itemsPassed = rawItems.reduce((sum, item) => sum + (item.acceptedQuantity || 0), 0);
    const itemsFailed = rawItems.reduce((sum, item) => sum + (item.rejectedQuantity || 0), 0);
    const calculatedInspected = rawItems.reduce(
      (sum, item) =>
        sum +
        (item.inspectedQuantity ||
          item.receivedQuantity ||
          ((item.acceptedQuantity || 0) + (item.rejectedQuantity || 0))),
      0
    );
    const itemsInspected =
      calculatedInspected > 0
        ? calculatedInspected
        : record.receivedQuantity || itemsPassed + itemsFailed;

    const supplierName =
      record.supplierName ||
      record.receivingNoteSummary?.supplierName ||
      '-';

    const itemResults: InspectionItemResult[] = rawItems.map((item) => ({
      itemName: item.itemName || 'Unnamed Item',
      sku: item.sku || '-',
      acceptedQuantity: item.acceptedQuantity || 0,
      rejectedQuantity: item.rejectedQuantity || 0,
      inspectedQuantity:
        item.inspectedQuantity ||
        ((item.acceptedQuantity || 0) + (item.rejectedQuantity || 0)),
      isPassed: item.isPassed
    }));

    return {
      id: record.id,
      inspectionNumber: record.id ? `INS-${record.id.slice(0, 8).toUpperCase()}` : 'N/A',
      receivingNoteNumber:
        record.grnNumber ||
        record.receivingNoteSummary?.grnNumber ||
        record.receivingNoteId ||
        '-',
      inspectionDate: this.toEastAfricaDate(record.inspectionDate),
      inspector:
        record.inspectorName ||
        (record.inspectorId ? `User (${record.inspectorId.slice(0, 8)})` : '-'),
      status: record.status
        ? this.toStatus(record.status)
        : record.isPassed
          ? 'Passed'
          : 'Failed',
      itemsInspected,
      itemsPassed,
      itemsFailed,
      supplierName,
      notes: record.deviationNotes || 'No deviation notes recorded.',
      itemResults
    };
  }

  private toStatus(status: string): Inspection['status'] {
    const normalized = status.toLowerCase();
    if (normalized.includes('pass') || normalized.includes('approved')) return 'Passed';
    if (normalized.includes('fail') || normalized.includes('reject')) return 'Failed';
    return 'Pending';
  }

  /**
   * Formats UTC timestamp into East Africa Time (EAT, Africa/Nairobi, UTC+3)
   * without UTC day shift.
   */
  private toEastAfricaDate(value?: string | Date): string {
    if (!value) return '-';
    try {
      const str = String(value).trim();
      const isoString =
        str.endsWith('Z') || str.includes('+') || (str.includes('T') && str.lastIndexOf('-') > 10)
          ? str
          : `${str}Z`;

      const date = new Date(isoString);
      if (Number.isNaN(date.getTime())) return str;

      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Nairobi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(date);
    } catch {
      return String(value);
    }
  }

  private extractErrorMessage(err: unknown): string {
    if (err && typeof err === 'object') {
      const errorObj = err as Record<string, unknown>;
      const status = typeof errorObj['status'] === 'number' ? errorObj['status'] : undefined;

      // 1. HTTP Status checks before generic messages
      if (status === 401) {
        return 'Session expired. Please log in again.';
      }
      if (status === 403) {
        return 'You do not have permission to view inspection records.';
      }
      if (status === 0) {
        return 'Unable to connect to the server. Please check your network connection.';
      }
      if (status === 404) {
        return 'The requested inspection record was not found.';
      }
      if (status && status >= 500) {
        return 'Server error occurred while loading inspection records. Please try again.';
      }

      // 2. Structured API payload messages (skipping raw Http failure strings)
      if (typeof errorObj['error'] === 'object' && errorObj['error'] !== null) {
        const nested = errorObj['error'] as Record<string, unknown>;
        if (typeof nested['message'] === 'string' && !nested['message'].startsWith('Http failure')) {
          return nested['message'];
        }
      }
      if (
        typeof errorObj['error'] === 'string' &&
        !errorObj['error'].startsWith('Http failure') &&
        errorObj['error'].length < 200
      ) {
        return errorObj['error'];
      }
    }
    return 'Failed to load inspection records. Please try again.';
  }

  private async triggerPdfDownload(inspection: Inspection): Promise<void> {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF();
    const pageWidth = pdf.internal.pageSize.getWidth();
    const leftMargin = 18;
    const contentWidth = pageWidth - leftMargin * 2;
    let cursorY = 22;

    // Header banner
    pdf.setFillColor(15, 23, 42);
    pdf.rect(0, 0, pageWidth, 34, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(18);
    pdf.text('PAS Quality Assurance - Record Management', leftMargin, 16);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    pdf.text(
      `QA Report: ${inspection.inspectionNumber} | Status: ${inspection.status}`,
      leftMargin,
      27
    );

    // Section 1: Inspection Details
    cursorY = 48;
    pdf.setTextColor(15, 23, 42);
    pdf.setFontSize(12);
    pdf.setFont('helvetica', 'bold');
    pdf.text('1. Inspection Details', leftMargin, cursorY);
    cursorY += 6;

    const rows = [
      { label: 'Inspection Ref', value: inspection.inspectionNumber },
      { label: 'GRN Number', value: inspection.receivingNoteNumber },
      { label: 'Inspection Date (EAT)', value: inspection.inspectionDate },
      { label: 'Inspector', value: inspection.inspector },
      { label: 'Verification Status', value: inspection.status },
      { label: 'Supplier', value: inspection.supplierName },
      { label: 'Inspected Units', value: `${inspection.itemsInspected} units` },
      { label: 'Accepted Units', value: `${inspection.itemsPassed} units` },
      { label: 'Rejected Units', value: `${inspection.itemsFailed} units` }
    ];

    rows.forEach((r) => {
      if (cursorY + 12 > pdf.internal.pageSize.getHeight() - 18) {
        pdf.addPage();
        cursorY = 20;
      }

      pdf.setDrawColor(226, 232, 240);
      pdf.line(leftMargin, cursorY + 1, pageWidth - leftMargin, cursorY + 1);

      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(71, 85, 105);
      pdf.setFontSize(10);
      pdf.text(`${r.label}:`, leftMargin, cursorY + 6);

      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(15, 23, 42);
      const wrappedVal = pdf.splitTextToSize(String(r.value), contentWidth - 48);
      pdf.text(wrappedVal, leftMargin + 48, cursorY + 6);

      const lineCount = wrappedVal.length;
      cursorY += lineCount * 5 + 3;
    });

    // Section 2: Inspected Item Results
    cursorY += 4;
    if (cursorY + 30 > pdf.internal.pageSize.getHeight() - 18) {
      pdf.addPage();
      cursorY = 20;
    }
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text('2. Inspected Item Results', leftMargin, cursorY);
    cursorY += 8;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    if (inspection.itemResults.length === 0) {
      pdf.setTextColor(100, 116, 139);
      pdf.text('No item-level results recorded for this inspection.', leftMargin, cursorY);
      cursorY += 8;
    } else {
      inspection.itemResults.forEach((item) => {
        if (cursorY + 8 > pdf.internal.pageSize.getHeight() - 18) {
          pdf.addPage();
          cursorY = 20;
        }

        const statusMark = item.isPassed ? '[PASSED]' : '[FAILED]';
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(item.isPassed ? 22 : 220, item.isPassed ? 163 : 38, item.isPassed ? 74 : 38);
        pdf.text(statusMark, leftMargin, cursorY);

        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(51, 65, 85);
        const itemText = `${item.itemName} (${item.sku}): Inspected ${item.inspectedQuantity}, Accepted ${item.acceptedQuantity}, Rejected ${item.rejectedQuantity}`;
        const wrappedTask = pdf.splitTextToSize(itemText, contentWidth - 25);
        pdf.text(wrappedTask, leftMargin + 22, cursorY);

        cursorY += wrappedTask.length * 5 + 3;
      });
    }

    // Section 3: Inspector Deviation Notes
    cursorY += 4;
    if (cursorY + 22 > pdf.internal.pageSize.getHeight() - 18) {
      pdf.addPage();
      cursorY = 20;
    }
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text('3. Inspector Deviation Notes', leftMargin, cursorY);
    cursorY += 6;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.setTextColor(51, 65, 85);
    const notesWrapped = pdf.splitTextToSize(inspection.notes, contentWidth);
    pdf.text(notesWrapped, leftMargin, cursorY);
    cursorY += notesWrapped.length * 5 + 6;

    pdf.save(`${inspection.inspectionNumber}_QA_Report.pdf`);
  }
}
