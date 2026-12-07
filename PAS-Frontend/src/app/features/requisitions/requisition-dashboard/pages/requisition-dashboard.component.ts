import { Component, DestroyRef, signal, computed, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SignalRService } from '../../../../core/services/signalr.service';
import {
  ProcurementRequisitionService,
  ProcurementRequisitionRecord,
} from '../../../../core/services/procurement-requisition.service';

type TabType = 'all' | 'pending' | 'approved' | 'rejected' | 'completed';

@Component({
  selector: 'app-requisition-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './requisition-dashboard.component.html',
  styleUrls: ['./requisition-dashboard.component.scss'],
})
export class RequisitionDashboardComponent implements OnInit {
  private readonly procurementService = inject(ProcurementRequisitionService);
  private readonly signalRService = inject(SignalRService);
  private readonly destroyRef = inject(DestroyRef);

  activeTab = signal<TabType>('all');
  searchQuery = signal('');
  urgencyFilter = signal('All');
  companyFilter = signal('All');
  currentPage = signal(1);
  rowsPerPage = signal(10);

  loading = signal(false);
  checkingReplies = signal(false);
  completingId = signal<string | null>(null);
  procurementRequisitions = signal<ProcurementRequisitionRecord[]>([]);

  showProcurementModal = signal(false);
  selectedProcurement = signal<ProcurementRequisitionRecord | null>(null);
  procurementEmailSending = signal(false);
  procurementEmailInput = signal('');
  procurementSubjectInput = signal('');
  procurementBodyInput = signal('');
  showManualAnalyze = signal(false);
  manualReplyFrom = signal('');
  manualReplySubject = signal('');
  manualReplyBody = signal('');
  analyzingSingle = signal(false);

  notification = signal<{ type: 'success' | 'error'; message: string } | null>(null);
  showExportDropdown = signal(false);

  normalizeStatus(pr: ProcurementRequisitionRecord): 'Pending' | 'Approved' | 'Rejected' | 'Completed' {
    const raw = (pr.status || pr.aiReplyStatus || 'Pending').trim().toLowerCase();
    if (raw === 'completed') return 'Completed';
    if (raw === 'approved') return 'Approved';
    if (raw === 'rejected') return 'Rejected';
    return 'Pending';
  }

  sentRequisitions = computed(() =>
    this.procurementRequisitions().filter((p) => p.emailSent === true)
  );

  tabCounts = computed(() => {
    const sent = this.sentRequisitions();
    return {
      all: sent.length,
      pending: sent.filter((p) => this.normalizeStatus(p) === 'Pending').length,
      approved: sent.filter((p) => this.normalizeStatus(p) === 'Approved').length,
      rejected: sent.filter((p) => this.normalizeStatus(p) === 'Rejected').length,
      completed: sent.filter((p) => this.normalizeStatus(p) === 'Completed').length,
    };
  });

  tabItems = [
    { key: 'all' as TabType, label: 'All Sent to Suppliers', icon: 'bi bi-send-check', count: () => this.tabCounts().all },
    { key: 'pending' as TabType, label: 'Pending (AI Watching)', icon: 'bi bi-clock', count: () => this.tabCounts().pending },
    { key: 'approved' as TabType, label: 'Approved by Supplier', icon: 'bi bi-check-circle', count: () => this.tabCounts().approved },
    { key: 'rejected' as TabType, label: 'Rejected', icon: 'bi bi-x-circle', count: () => this.tabCounts().rejected },
    { key: 'completed' as TabType, label: 'Completed', icon: 'bi bi-check2-all', count: () => this.tabCounts().completed },
  ];

  uniqueCompanies = computed(() => {
    const seen = new Set<string>();
    return this.sentRequisitions()
      .map((p) => p.companyName)
      .filter((name) => {
        if (!name || seen.has(name)) return false;
        seen.add(name);
        return true;
      })
      .sort();
  });

  filteredProcurementRequisitions = computed(() => {
    const tab = this.activeTab();
    const q = this.searchQuery().toLowerCase().trim();
    const company = this.companyFilter();
    const urg = this.urgencyFilter();

    return this.sentRequisitions().filter((p) => {
      const st = this.normalizeStatus(p);
      if (tab === 'pending' && st !== 'Pending') return false;
      if (tab === 'approved' && st !== 'Approved') return false;
      if (tab === 'rejected' && st !== 'Rejected') return false;
      if (tab === 'completed' && st !== 'Completed') return false;

      if (company !== 'All' && p.companyName !== company) return false;
      if (urg !== 'All' && (p.urgency || '').toLowerCase() !== urg.toLowerCase()) return false;
      if (!q) return true;
      return (
        p.companyName.toLowerCase().includes(q) ||
        p.requisitionNumber.toLowerCase().includes(q) ||
        (p.companyEmail || '').toLowerCase().includes(q) ||
        (p.aiReplySummary || '').toLowerCase().includes(q) ||
        p.items.some((i) => i.itemName.toLowerCase().includes(q) || (i.sku || '').toLowerCase().includes(q))
      );
    });
  });

  pagedProcurementRequisitions = computed(() => {
    const start = (this.currentPage() - 1) * this.rowsPerPage();
    return this.filteredProcurementRequisitions().slice(start, start + this.rowsPerPage());
  });

  totalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredProcurementRequisitions().length / this.rowsPerPage()))
  );

  displayRange = computed(() => {
    const count = this.filteredProcurementRequisitions().length;
    if (count === 0) return { start: 0, end: 0 };
    const start = (this.currentPage() - 1) * this.rowsPerPage() + 1;
    return { start, end: Math.min(this.currentPage() * this.rowsPerPage(), count) };
  });

  ngOnInit(): void {
    this.loadData();
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (evt.entityType === 'ProcurementRequisition') {
          this.loadData();
        }
      });
  }

  loadData(): void {
    this.loading.set(true);
    this.procurementService.getAll({ sentOnly: true }).subscribe({
      next: (res) => {
        const list = Array.isArray(res?.data) ? res.data : [];
        this.procurementRequisitions.set(list.filter((r) => r.emailSent === true));
        const openId = this.selectedProcurement()?.id;
        if (openId) {
          const refreshed = list.find((r) => r.id === openId);
          if (refreshed) this.selectedProcurement.set(refreshed);
        }
        this.loading.set(false);
      },
      error: () => {
        this.procurementRequisitions.set([]);
        this.loading.set(false);
      },
    });
  }

  checkAllAiReplies(): void {
    this.checkingReplies.set(true);
    this.procurementService.checkAllReplies().subscribe({
      next: (res) => {
        this.checkingReplies.set(false);
        const msg = res?.data?.message || res?.message || 'AI email check finished.';
        this.notification.set({ type: 'success', message: msg });
        this.autoDismissNotification();
        this.loadData();
      },
      error: (err: any) => {
        this.checkingReplies.set(false);
        this.notification.set({
          type: 'error',
          message: err?.error?.message || 'Failed to check supplier inbox replies.',
        });
        this.autoDismissNotification();
      },
    });
  }

  checkSingleAiReply(pr: ProcurementRequisitionRecord): void {
    this.analyzingSingle.set(true);
    this.procurementService.checkReply(pr.id).subscribe({
      next: (res) => {
        this.analyzingSingle.set(false);
        this.notification.set({
          type: 'success',
          message: res?.message || `AI checked email replies for ${pr.requisitionNumber}.`,
        });
        this.autoDismissNotification();
        this.loadData();
      },
      error: (err: any) => {
        this.analyzingSingle.set(false);
        this.notification.set({
          type: 'error',
          message: err?.error?.message || 'Failed to analyze email reply.',
        });
        this.autoDismissNotification();
      },
    });
  }

  analyzeManualReply(): void {
    const pr = this.selectedProcurement();
    if (!pr) return;
    const body = this.manualReplyBody().trim();
    const subject = this.manualReplySubject().trim();
    if (!body && !subject) {
      this.notification.set({ type: 'error', message: 'Enter or paste the supplier reply email content to analyze.' });
      this.autoDismissNotification();
      return;
    }
    this.analyzingSingle.set(true);
    this.procurementService
      .checkReply(pr.id, {
        replyFrom: this.manualReplyFrom().trim() || pr.companyEmail,
        replySubject: subject || `Re: ${pr.emailSubject}`,
        replyBody: body,
      })
      .subscribe({
        next: (res) => {
          this.analyzingSingle.set(false);
          if (res?.data?.record) {
            this.selectedProcurement.set(res.data.record);
          }
          this.showManualAnalyze.set(false);
          this.manualReplyBody.set('');
          this.notification.set({
            type: 'success',
            message: res?.message || 'Supplier reply classified by AI.',
          });
          this.autoDismissNotification();
          this.loadData();
        },
        error: (err: any) => {
          this.analyzingSingle.set(false);
          this.notification.set({
            type: 'error',
            message: err?.error?.message || 'Failed to analyze supplier reply.',
          });
          this.autoDismissNotification();
        },
      });
  }

  markProcurementCompleted(pr: ProcurementRequisitionRecord): void {
    if (this.normalizeStatus(pr) !== 'Approved') {
      this.notification.set({
        type: 'error',
        message: 'Only Approved supplier requisitions can be marked as Completed.',
      });
      this.autoDismissNotification();
      return;
    }
    this.completingId.set(pr.id);
    this.procurementService.completeRequisition(pr.id).subscribe({
      next: (res) => {
        this.completingId.set(null);
        if (res?.data && this.selectedProcurement()?.id === pr.id) {
          this.selectedProcurement.set(res.data);
        }
        this.notification.set({
          type: 'success',
          message: `${pr.requisitionNumber} (${pr.companyName}) marked as Completed and moved to the Completed section.`,
        });
        this.autoDismissNotification();
        this.loadData();
      },
      error: (err: any) => {
        this.completingId.set(null);
        this.notification.set({
          type: 'error',
          message: err?.error?.message || 'Failed to mark requisition as Completed.',
        });
        this.autoDismissNotification();
      },
    });
  }

  switchTab(tab: TabType): void {
    this.activeTab.set(tab);
    this.currentPage.set(1);
  }

  onSearch(e: Event): void {
    this.searchQuery.set((e.target as HTMLInputElement).value);
    this.currentPage.set(1);
  }

  onUrgencyFilter(e: Event): void {
    this.urgencyFilter.set((e.target as HTMLSelectElement).value);
    this.currentPage.set(1);
  }

  onRowsPerPageChange(e: Event): void {
    this.rowsPerPage.set(+(e.target as HTMLSelectElement).value);
    this.currentPage.set(1);
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.urgencyFilter.set('All');
    this.companyFilter.set('All');
    this.currentPage.set(1);
  }

  onCompanyFilter(e: Event): void {
    this.companyFilter.set((e.target as HTMLSelectElement).value);
    this.currentPage.set(1);
  }

  openProcurementModal(pr: ProcurementRequisitionRecord): void {
    this.selectedProcurement.set(pr);
    this.procurementEmailInput.set(pr.companyEmail || '');
    this.procurementSubjectInput.set(pr.emailSubject || '');
    this.procurementBodyInput.set(pr.emailBody || '');
    this.showManualAnalyze.set(false);
    this.manualReplyFrom.set(pr.companyEmail || '');
    this.manualReplySubject.set(`Re: ${pr.emailSubject || pr.requisitionNumber}`);
    this.manualReplyBody.set('');
    this.showProcurementModal.set(true);
  }

  closeProcurementModal(): void {
    this.showProcurementModal.set(false);
    this.selectedProcurement.set(null);
  }

  async downloadCompanyRequisitionPdf(pr: ProcurementRequisitionRecord): Promise<void> {
    await this.procurementService.downloadCompanyPdf(pr);
  }

  sendProcurementEmail(): void {
    const pr = this.selectedProcurement();
    if (!pr) return;
    const recipient = this.procurementEmailInput().trim();
    if (!recipient) {
      this.notification.set({ type: 'error', message: 'Please enter the Company Email address.' });
      this.autoDismissNotification();
      return;
    }
    this.procurementEmailSending.set(true);
    this.procurementService
      .sendEmail(pr.id, {
        companyEmail: recipient,
        subject: this.procurementSubjectInput(),
        body: this.procurementBodyInput(),
      })
      .subscribe({
        next: (res) => {
          this.procurementEmailSending.set(false);
          if (res.data?.record) {
            this.selectedProcurement.set(res.data.record);
          }
          this.notification.set({
            type: res.data?.sent ? 'success' : 'error',
            message: res.message || (res.data?.sent ? `Email sent to ${recipient}` : 'Failed to send email.'),
          });
          this.autoDismissNotification();
          this.loadData();
        },
        error: (err: any) => {
          this.procurementEmailSending.set(false);
          this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to send formal email.' });
          this.autoDismissNotification();
        },
      });
  }

  goToPage(page: number): void {
    this.currentPage.set(page);
  }

  getPageArray(): number[] {
    return Array.from({ length: this.totalPages() }, (_, i) => i + 1);
  }

  exportCSV(): void {
    this.showExportDropdown.set(false);
    const rows = this.filteredProcurementRequisitions();
    if (!rows.length) return;

    const header = ['ReqNumber', 'CompanyName', 'CompanyEmail', 'Items', 'Urgency', 'Status', 'AI Summary', 'SentAt'];
    const lines = rows.map((p) =>
      [
        p.requisitionNumber,
        `"${(p.companyName || '').replace(/"/g, '""')}"`,
        `"${(p.companyEmail || '').replace(/"/g, '""')}"`,
        String(p.items.length),
        p.urgency,
        this.normalizeStatus(p),
        `"${(p.aiReplySummary || '').replace(/"/g, '""')}"`,
        this.formatDate(p.emailSentAt || p.createdAt),
      ].join(',')
    );
    const csv = [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'supplier-requisitions.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  formatDate(iso?: string): string {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  private autoDismissNotification(): void {
    setTimeout(() => this.notification.set(null), 5000);
  }

  dismissNotification(): void {
    this.notification.set(null);
  }
}
