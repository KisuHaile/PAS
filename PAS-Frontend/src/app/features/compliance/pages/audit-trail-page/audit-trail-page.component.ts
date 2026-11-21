import { Component, signal, computed, inject, OnInit, DestroyRef } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuditTrailService } from '../../../common/audit-trail/services/audit-trail.service';
import {
  AuditSummary,
  AuditTrail,
} from '../../../common/audit-trail/models/audit-trail.model';

// Preserved interfaces for backward compatibility
export interface SystemActivity {
  timestamp: string;
  user: string;
  action: string;
  entity: string;
  entityId: string;
  details: string;
  status: string;
}

export interface UserActionSummary {
  user: string;
  create: number;
  update: number;
  delete: number;
  view: number;
  export: number;
  login: number;
  total: number;
}

export interface PropertyChange {
  date: string;
  property: string;
  changeType: string;
  oldValue: string;
  newValue: string;
  user: string;
  status: string;
}

export interface StockMovement {
  date: string;
  item: string;
  type: string;
  quantity: string;
  reference: string;
  user: string;
  status: string;
}

export interface RequisitionAudit {
  srNumber: string;
  requester: string;
  value: string;
  approver: string;
  status: string;
  approvalChain: string;
  compliance: string;
}

export interface UserLoginHistory {
  dateTime: string;
  user: string;
  ipAddress: string;
  status: string;
  location: string;
}

export interface DataExportLog {
  dateTime: string;
  user: string;
  exportType: string;
  records: string;
  format: string;
  status: string;
}

@Component({
  selector: 'app-audit-trail-page',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe],
  templateUrl: './audit-trail-page.component.html',
  styleUrl: './audit-trail-page.component.scss',
})
export class AuditTrailPageComponent implements OnInit {
  private readonly auditTrailService = inject(AuditTrailService);
  private readonly destroyRef = inject(DestroyRef);

  // Search debounce stream
  private readonly searchSubject = new Subject<string>();

  // Filter signals
  readonly searchQuery = signal('');
  readonly selectedAction = signal('All');
  readonly selectedEntity = signal('All');
  readonly selectedDatePreset = signal<'all' | 'today' | '7days' | 'month' | 'custom'>('all');
  readonly customStartDate = signal('');
  readonly customEndDate = signal('');

  // Pagination signals
  readonly currentPage = signal(1);
  readonly pageSize = signal(20);
  readonly totalPages = signal(1);
  readonly totalCount = signal(0);

  // Data signals
  readonly auditTrails = signal<AuditTrail[]>([]);
  readonly summary = signal<AuditSummary | null>(null);
  readonly availableActions = signal<string[]>([]);
  readonly availableEntities = signal<string[]>([]);

  // UI state signals
  readonly loading = signal(false);
  readonly summaryLoading = signal(false);
  readonly error = signal<string | null>(null);

  // Preserved mock arrays to avoid breaking any callers/tests that might reference them
  systemActivities: SystemActivity[] = [];
  userActionSummaries: UserActionSummary[] = [];
  propertyChanges: PropertyChange[] = [];
  stockMovements: StockMovement[] = [];
  requisitionAudits: RequisitionAudit[] = [];
  userLoginHistory: UserLoginHistory[] = [];
  dataExportLogs: DataExportLog[] = [];

  readonly displayRange = computed(() => {
    const total = this.totalCount();
    if (total === 0) return { start: 0, end: 0 };
    const start = (this.currentPage() - 1) * this.pageSize() + 1;
    const end = Math.min(this.currentPage() * this.pageSize(), total);
    return { start, end };
  });

  readonly visiblePages = computed(() => {
    const total = this.totalPages();
    const current = this.currentPage();
    const pages: number[] = [];
    const maxVisible = 5;

    let start = Math.max(1, current - Math.floor(maxVisible / 2));
    let end = Math.min(total, start + maxVisible - 1);

    if (end - start + 1 < maxVisible) {
      start = Math.max(1, end - maxVisible + 1);
    }

    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  });

  constructor() {
    this.searchSubject
      .pipe(
        debounceTime(350),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((term) => {
        this.searchQuery.set(term);
        this.currentPage.set(1);
        this.loadAuditTrails();
      });
  }

  ngOnInit(): void {
    this.loadFilters();
    this.loadSummary();
    this.loadAuditTrails();
  }

  onSearchInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.searchSubject.next(val);
  }

  onActionChange(action: string): void {
    this.selectedAction.set(action);
    this.currentPage.set(1);
    this.loadAuditTrails();
  }

  onEntityChange(entity: string): void {
    this.selectedEntity.set(entity);
    this.currentPage.set(1);
    this.loadAuditTrails();
  }

  onDatePresetChange(preset: 'all' | 'today' | '7days' | 'month' | 'custom'): void {
    this.selectedDatePreset.set(preset);
    this.currentPage.set(1);
    this.loadAuditTrails();
  }

  onCustomDateChange(): void {
    this.currentPage.set(1);
    this.loadAuditTrails();
  }

  clearFilters(): void {
    this.searchQuery.set('');
    this.selectedAction.set('All');
    this.selectedEntity.set('All');
    this.selectedDatePreset.set('all');
    this.customStartDate.set('');
    this.customEndDate.set('');
    this.currentPage.set(1);
    this.loadAuditTrails();
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages() || page === this.currentPage()) {
      return;
    }
    this.currentPage.set(page);
    this.loadAuditTrails();
  }

  nextPage(): void {
    if (this.currentPage() < this.totalPages()) {
      this.goToPage(this.currentPage() + 1);
    }
  }

  prevPage(): void {
    if (this.currentPage() > 1) {
      this.goToPage(this.currentPage() - 1);
    }
  }

  loadAuditTrails(): void {
    this.loading.set(true);
    this.error.set(null);

    const dateRange = this.calculateDateRange();
    this.auditTrailService
      .getAuditTrails({
        userName: this.searchQuery() || undefined,
        action: this.selectedAction() !== 'All' ? this.selectedAction() : undefined,
        entityName: this.selectedEntity() !== 'All' ? this.selectedEntity() : undefined,
        fromDate: dateRange.fromDate,
        toDate: dateRange.toDate,
        pageNumber: this.currentPage(),
        pageSize: this.pageSize(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.loading.set(false);
          if (response.success && response.data) {
            this.auditTrails.set(response.data.items || []);
            this.totalPages.set(response.data.totalPages || 1);
            this.totalCount.set(response.data.totalCount || 0);
          } else {
            this.error.set(response.message || 'Failed to load audit trails.');
          }
        },
        error: (err) => {
          this.loading.set(false);
          const msg = err?.error?.message || err?.message || 'Error communicating with server.';
          this.error.set(msg);
        },
      });
  }

  loadSummary(): void {
    this.summaryLoading.set(true);
    this.auditTrailService
      .getSummary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.summaryLoading.set(false);
          if (response.success && response.data) {
            this.summary.set(response.data);
          }
        },
        error: () => {
          this.summaryLoading.set(false);
        },
      });
  }

  loadFilters(): void {
    this.auditTrailService
      .getFilters()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response.success && response.data) {
            this.availableActions.set(response.data.actions || []);
            this.availableEntities.set(response.data.entityNames || []);
          }
        },
      });
  }

  private calculateDateRange(): { fromDate?: string; toDate?: string } {
    const preset = this.selectedDatePreset();
    if (preset === 'all') {
      return {};
    }

    const eatOffsetMs = 3 * 60 * 60 * 1000; // EAT is UTC+3
    const nowUtcMs = Date.now();
    const eatNow = new Date(nowUtcMs + eatOffsetMs);

    const year = eatNow.getUTCFullYear();
    const month = eatNow.getUTCMonth();
    const day = eatNow.getUTCDate();

    const endOfTodayUtcMs = Date.UTC(year, month, day, 23, 59, 59, 999) - eatOffsetMs;

    if (preset === 'today') {
      const startOfTodayUtcMs = Date.UTC(year, month, day, 0, 0, 0, 0) - eatOffsetMs;
      return {
        fromDate: new Date(startOfTodayUtcMs).toISOString(),
        toDate: new Date(endOfTodayUtcMs).toISOString(),
      };
    }

    if (preset === '7days') {
      const startOf7DaysUtcMs = Date.UTC(year, month, day - 6, 0, 0, 0, 0) - eatOffsetMs;
      return {
        fromDate: new Date(startOf7DaysUtcMs).toISOString(),
        toDate: new Date(endOfTodayUtcMs).toISOString(),
      };
    }

    if (preset === 'month') {
      const startOfMonthUtcMs = Date.UTC(year, month, 1, 0, 0, 0, 0) - eatOffsetMs;
      return {
        fromDate: new Date(startOfMonthUtcMs).toISOString(),
        toDate: new Date(endOfTodayUtcMs).toISOString(),
      };
    }

    if (preset === 'custom') {
      let fromDate: string | undefined;
      let toDate: string | undefined;

      if (this.customStartDate()) {
        const parts = this.customStartDate().split('-').map(Number);
        if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
          fromDate = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0) - eatOffsetMs).toISOString();
        }
      }

      if (this.customEndDate()) {
        const parts = this.customEndDate().split('-').map(Number);
        if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
          toDate = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999) - eatOffsetMs).toISOString();
        }
      }

      return { fromDate, toDate };
    }

    return {};
  }
}
