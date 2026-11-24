import { Component, signal, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  DisposalService,
  DisposalRecord,
  DisposalRecordDetail
} from '../../../../core/services/disposal.service';

@Component({
  selector: 'app-disposal-records',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './disposal-records.component.html',
  styleUrls: ['./disposal-records.component.scss']
})
export class DisposalRecordsComponent implements OnInit {
  private readonly disposalService = inject(DisposalService);

  // Records list state
  readonly records = signal<DisposalRecord[]>([]);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  // Filters & pagination
  readonly statusTabs = ['All', 'Pending', 'Approved', 'Rejected'] as const;
  readonly activeStatus = signal<string>('All');
  readonly searchTerm = signal<string>('');
  readonly currentPage = signal<number>(1);
  readonly pageSize = signal<number>(10);
  readonly totalCount = signal<number>(0);
  readonly totalPages = signal<number>(0);
  readonly hasPreviousPage = signal<boolean>(false);
  readonly hasNextPage = signal<boolean>(false);

  // Notification state
  readonly notification = signal<{ type: 'success' | 'error'; message: string } | null>(null);

  // Detail Modal state
  readonly showDetailModal = signal<boolean>(false);
  readonly detailLoading = signal<boolean>(false);
  readonly selectedDetail = signal<DisposalRecordDetail | null>(null);
  readonly detailError = signal<string | null>(null);

  // Decision Modal state (Approve / Reject)
  readonly showDecisionModal = signal<boolean>(false);
  readonly decisionTarget = signal<DisposalRecord | null>(null);
  readonly decisionType = signal<'approve' | 'reject'>('approve');
  readonly decisionRemarks = signal<string>('');
  readonly decisionActualValue = signal<number | null>(null);
  readonly decisionSubmitting = signal<boolean>(false);
  readonly decisionError = signal<string | null>(null);

  ngOnInit(): void {
    this.loadRecords();
  }

  loadRecords(): void {
    this.loading.set(true);
    this.error.set(null);

    this.disposalService
      .getAll({
        status: this.activeStatus() === 'All' ? undefined : this.activeStatus(),
        searchTerm: this.searchTerm().trim() || undefined,
        pageNumber: this.currentPage(),
        pageSize: this.pageSize()
      })
      .subscribe({
        next: (response) => {
          if (response && response.success && response.data) {
            this.records.set(response.data.items || []);
            this.totalCount.set(response.data.totalCount || 0);
            this.totalPages.set(response.data.totalPages || 0);
            this.hasPreviousPage.set(response.data.hasPreviousPage || false);
            this.hasNextPage.set(response.data.hasNextPage || false);
          } else {
            this.records.set([]);
            this.totalCount.set(0);
            this.totalPages.set(0);
          }
          this.loading.set(false);
        },
        error: (err) => {
          this.records.set([]);
          this.totalCount.set(0);
          this.totalPages.set(0);
          this.error.set(this.extractErrorMessage(err, 'Failed to load disposal records.'));
          this.loading.set(false);
        }
      });
  }

  onStatusTab(status: string): void {
    this.activeStatus.set(status);
    this.currentPage.set(1);
    this.loadRecords();
  }

  onSearch(e: Event): void {
    const value = (e.target as HTMLInputElement).value;
    this.searchTerm.set(value);
    this.currentPage.set(1);
    this.loadRecords();
  }

  goToPage(page: number): void {
    if (page < 1 || (this.totalPages() > 0 && page > this.totalPages())) {
      return;
    }
    this.currentPage.set(page);
    this.loadRecords();
  }

  // Details Modal
  openDetailModal(record: DisposalRecord): void {
    this.showDetailModal.set(true);
    this.detailLoading.set(true);
    this.detailError.set(null);
    this.selectedDetail.set(null);

    this.disposalService.getById(record.id).subscribe({
      next: (response) => {
        if (response && response.success && response.data) {
          this.selectedDetail.set(response.data);
        } else {
          this.detailError.set(response?.message || 'Could not load details.');
        }
        this.detailLoading.set(false);
      },
      error: (err) => {
        this.detailError.set(this.extractErrorMessage(err, 'Failed to load disposal details.'));
        this.detailLoading.set(false);
      }
    });
  }

  closeDetailModal(): void {
    this.showDetailModal.set(false);
    this.selectedDetail.set(null);
    this.detailError.set(null);
  }

  // Decision Modal
  openDecisionModal(record: DisposalRecord, type: 'approve' | 'reject'): void {
    this.decisionTarget.set(record);
    this.decisionType.set(type);
    this.decisionRemarks.set('');
    this.decisionActualValue.set(null);
    this.decisionError.set(null);
    this.decisionSubmitting.set(false);
    this.showDecisionModal.set(true);
  }

  closeDecisionModal(): void {
    this.showDecisionModal.set(false);
    this.decisionTarget.set(null);
    this.decisionError.set(null);
    this.decisionSubmitting.set(false);
  }

  submitDecision(): void {
    const target = this.decisionTarget();
    if (!target) return;

    const isApproved = this.decisionType() === 'approve';
    const remarks = this.decisionRemarks().trim();

    if (!isApproved && !remarks) {
      this.decisionError.set('Remarks are required when rejecting a disposal request.');
      return;
    }

    this.decisionSubmitting.set(true);
    this.decisionError.set(null);

    this.disposalService
      .decide(target.id, {
        id: target.id,
        isApproved,
        remarks: remarks || undefined,
        actualValue: isApproved && this.decisionActualValue() != null ? Number(this.decisionActualValue()) : undefined
      })
      .subscribe({
        next: (response) => {
          this.decisionSubmitting.set(false);
          if (response && response.success === false) {
            const msg = response.message || 'Operation failed.';
            this.decisionError.set(msg);
            this.showNotification('error', msg);
            return;
          }

          const actionVerb = isApproved ? 'approved' : 'rejected';
          this.showNotification('success', `Disposal request successfully ${actionVerb}.`);
          this.closeDecisionModal();
          this.loadRecords();
        },
        error: (err) => {
          this.decisionSubmitting.set(false);
          const msg = this.extractErrorMessage(err, `Failed to ${isApproved ? 'approve' : 'reject'} disposal request.`);
          this.decisionError.set(msg);
          this.showNotification('error', msg);
        }
      });
  }

  // Helpers
  formatValue(value?: number | null): string {
    if (value == null || isNaN(value)) return '0';
    return value.toLocaleString();
  }

  formatDate(dateStr?: string | null): string {
    if (!dateStr) return 'N/A';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dateStr;
    }
  }

  private extractErrorMessage(err: any, fallback: string): string {
    const e = err?.error;
    if (Array.isArray(e?.Errors) && e.Errors.length > 0) {
      return e.Errors.join(' ');
    }
    if (Array.isArray(e?.errors) && e.errors.length > 0) {
      return e.errors.join(' ');
    }
    return e?.message || e?.Message || fallback;
  }

  private showNotification(type: 'success' | 'error', message: string): void {
    this.notification.set({ type, message });
    setTimeout(() => {
      this.notification.set(null);
    }, 4500);
  }

  dismissNotification(): void {
    this.notification.set(null);
  }
}
