import { Component, DestroyRef, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, of, timer } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';
import {
  AuditsService,
  ComplianceAuditDetailDto,
  ComplianceAuditDto,
  ComplianceAuditSummaryDto,
  GetAuditsParams,
} from '../../../../core/services/audits.service';
import { AuthService } from '../../../../core/services/auth.service';

export type AuditsPageMode = 'all' | 'pending' | 'completed';

export const AUDIT_SCOPE_SUGGESTIONS = [
  'Inventory',
  'Properties',
  'Disposals',
  'Receiving & Inspections',
  'Requisitions',
  'Documents',
  'General Compliance',
] as const;

@Component({
  selector: 'app-compliance-audits',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './compliance-audits.component.html',
  styleUrls: ['./compliance-audits.component.scss'],
})
export class ComplianceAuditsComponent implements OnInit, OnDestroy {
  private readonly auditsService = inject(AuditsService);
  private readonly authService = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly scopeSuggestions = AUDIT_SCOPE_SUGGESTIONS;

  // Route mode
  readonly mode = signal<AuditsPageMode>('all');

  readonly pageTitle = computed(() => {
    switch (this.mode()) {
      case 'pending':
        return 'Pending Audits';
      case 'completed':
        return 'Completed Audits';
      default:
        return 'All Audits';
    }
  });

  readonly pageSubtitle = computed(() => {
    switch (this.mode()) {
      case 'pending':
        return 'Planned and in-progress compliance reviews';
      case 'completed':
        return 'Finished compliance audits and recorded findings';
      default:
        return 'Compliance audit engagements & lifecycle tracking';
    }
  });

  readonly statusTabs = computed<readonly { value: string; label: string }[]>(() => {
    if (this.mode() === 'pending') {
      return [
        { value: 'Pending', label: 'All Pending' },
        { value: 'Planned', label: 'Planned' },
        { value: 'In Progress', label: 'In Progress' },
      ];
    }
    if (this.mode() === 'completed') {
      return [{ value: 'Completed', label: 'Completed' }];
    }
    return [
      { value: 'All', label: 'All' },
      { value: 'Pending', label: 'Pending' },
      { value: 'Planned', label: 'Planned' },
      { value: 'In Progress', label: 'In Progress' },
      { value: 'Completed', label: 'Completed' },
    ];
  });

  // Permissions (Admin has blanket access)
  readonly isAdmin = computed(() => this.authService.hasAnyRole(['Admin', 'Super Admin']));
  readonly canCreate = computed(() => this.isAdmin() || this.authService.hasPermission('ComplianceAudits.Create'));
  readonly canEdit = computed(() => this.isAdmin() || this.authService.hasPermission('ComplianceAudits.Edit'));
  readonly canComplete = computed(() => this.isAdmin() || this.authService.hasPermission('ComplianceAudits.Complete'));

  // List & summary state
  readonly audits = signal<ComplianceAuditDto[]>([]);
  readonly summary = signal<ComplianceAuditSummaryDto | null>(null);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  // Filters & pagination
  readonly activeStatus = signal<string>('All');
  readonly searchTerm = signal<string>('');
  readonly currentPage = signal<number>(1);
  readonly pageSize = signal<number>(10);
  readonly totalCount = signal<number>(0);
  readonly totalPages = signal<number>(0);
  readonly hasPreviousPage = signal<boolean>(false);
  readonly hasNextPage = signal<boolean>(false);

  // Inline toast notification
  readonly notification = signal<{ type: 'success' | 'error'; message: string } | null>(null);
  private notificationTimer?: ReturnType<typeof setTimeout>;

  // Create / Edit modal state
  readonly showFormModal = signal<boolean>(false);
  readonly editingAudit = signal<ComplianceAuditDto | null>(null);
  readonly formTitle = signal<string>('');
  readonly formScope = signal<string>('');
  readonly formLeadAuditor = signal<string>('');
  readonly formPlannedStartDate = signal<string>('');
  readonly formDueDate = signal<string>('');
  readonly formFindings = signal<string>('');
  readonly formSubmitting = signal<boolean>(false);
  readonly formError = signal<string | null>(null);

  // Complete modal state
  readonly showCompleteModal = signal<boolean>(false);
  readonly completeTarget = signal<ComplianceAuditDto | null>(null);
  readonly completeFindings = signal<string>('');
  readonly completeSubmitting = signal<boolean>(false);
  readonly completeError = signal<string | null>(null);

  // Start action in-flight state
  readonly startingAuditId = signal<string | null>(null);

  // Detail modal state
  readonly showDetailModal = signal<boolean>(false);
  readonly detailLoading = signal<boolean>(false);
  readonly detailError = signal<string | null>(null);
  readonly selectedDetail = signal<ComplianceAuditDetailDto | null>(null);

  // Reactive search & load pipelines
  private readonly searchAction$ = new Subject<{ term: string; immediate: boolean }>();
  private lastExecutedSearch = '';
  private readonly loadTrigger$ = new Subject<GetAuditsParams>();

  ngOnInit(): void {
    this.setupReactivePipeline();

    this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((data) => {
      const routeMode = data['mode'] as AuditsPageMode | undefined;
      const resolvedMode: AuditsPageMode =
        routeMode === 'pending' || routeMode === 'completed' ? routeMode : 'all';

      this.mode.set(resolvedMode);
      this.activeStatus.set(
        resolvedMode === 'pending' ? 'Pending' : resolvedMode === 'completed' ? 'Completed' : 'All'
      );
      this.searchTerm.set('');
      this.lastExecutedSearch = '';
      this.currentPage.set(1);
      this.refreshAll();
    });
  }

  ngOnDestroy(): void {
    if (this.notificationTimer) {
      clearTimeout(this.notificationTimer);
    }
  }

  private setupReactivePipeline(): void {
    this.searchAction$
      .pipe(
        switchMap(({ term, immediate }) =>
          immediate ? of(term) : timer(300).pipe(map(() => term))
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((term) => {
        if (term !== this.lastExecutedSearch) {
          this.lastExecutedSearch = term;
          this.searchTerm.set(term);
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
        switchMap((params) =>
          this.auditsService.getAll(params).pipe(
            catchError((err) => {
              this.error.set(this.extractErrorMessage(err, 'Failed to load compliance audits.'));
              this.audits.set([]);
              this.totalCount.set(0);
              this.totalPages.set(0);
              this.hasPreviousPage.set(false);
              this.hasNextPage.set(false);
              this.loading.set(false);
              return of(null);
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((res) => {
        if (res && res.success && res.data) {
          this.audits.set(res.data.items || []);
          this.totalCount.set(res.data.totalCount || 0);
          this.totalPages.set(res.data.totalPages || 0);
          this.hasPreviousPage.set(res.data.hasPreviousPage || false);
          this.hasNextPage.set(res.data.hasNextPage || false);
          this.error.set(null);
        } else if (res !== null) {
          this.error.set(res.message || 'Failed to load compliance audits.');
          this.audits.set([]);
          this.totalCount.set(0);
          this.totalPages.set(0);
        }
        this.loading.set(false);
      });
  }

  refreshAll(): void {
    this.loadSummary();
    this.triggerLoad();
  }

  loadSummary(): void {
    this.auditsService
      .getSummary()
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((res) => {
        if (res && res.success && res.data) {
          this.summary.set(res.data);
        }
      });
  }

  triggerLoad(): void {
    this.loadTrigger$.next({
      status: this.activeStatus() !== 'All' ? this.activeStatus() : undefined,
      searchTerm: this.searchTerm().trim() || undefined,
      pageNumber: this.currentPage(),
      pageSize: this.pageSize(),
    });
  }

  onStatusTab(status: string): void {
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
    this.searchAction$.next({ term: '', immediate: true });
  }

  resetFilters(): void {
    const defaultStatus =
      this.mode() === 'pending' ? 'Pending' : this.mode() === 'completed' ? 'Completed' : 'All';
    this.activeStatus.set(defaultStatus);
    this.searchTerm.set('');
    this.lastExecutedSearch = '';
    this.currentPage.set(1);
    this.triggerLoad();
  }

  hasActiveFilters(): boolean {
    const defaultStatus =
      this.mode() === 'pending' ? 'Pending' : this.mode() === 'completed' ? 'Completed' : 'All';
    return this.activeStatus() !== defaultStatus || this.searchTerm().trim().length > 0;
  }

  goToPage(page: number): void {
    if (page < 1 || (this.totalPages() > 0 && page > this.totalPages())) return;
    this.currentPage.set(page);
    this.triggerLoad();
  }

  // ==================== CREATE / EDIT MODAL ====================

  openCreateModal(): void {
    if (!this.canCreate()) return;
    const currentUser = this.authService.getCurrentUser();
    const defaultAuditor = currentUser?.fullName?.trim() || currentUser?.username?.trim() || '';
    const today = this.todayIsoDate();

    this.editingAudit.set(null);
    this.formTitle.set('');
    this.formScope.set('');
    this.formLeadAuditor.set(defaultAuditor);
    this.formPlannedStartDate.set(today);
    this.formDueDate.set(today);
    this.formFindings.set('');
    this.formError.set(null);
    this.formSubmitting.set(false);
    this.showFormModal.set(true);
  }

  openEditModal(audit: ComplianceAuditDto): void {
    if (!this.canEdit() || audit.status === 'Completed') return;
    this.editingAudit.set(audit);
    this.formTitle.set(audit.title);
    this.formScope.set(audit.scope);
    this.formLeadAuditor.set(audit.leadAuditorName);
    this.formPlannedStartDate.set(this.toInputDate(audit.plannedStartDate));
    this.formDueDate.set(this.toInputDate(audit.dueDate));
    this.formFindings.set(audit.findings ?? '');
    this.formError.set(null);
    this.formSubmitting.set(false);
    this.showFormModal.set(true);
  }

  closeFormModal(): void {
    if (this.formSubmitting()) return;
    this.showFormModal.set(false);
    this.editingAudit.set(null);
    this.formError.set(null);
  }

  submitForm(): void {
    const title = this.formTitle().trim();
    const scope = this.formScope().trim();
    const leadAuditor = this.formLeadAuditor().trim();
    const startDate = this.formPlannedStartDate();
    const dueDate = this.formDueDate();
    const findings = this.formFindings().trim();
    const editing = this.editingAudit();

    if (!title) {
      this.formError.set('Audit title is required.');
      return;
    }
    if (!scope) {
      this.formError.set('Audit scope or module is required.');
      return;
    }
    if (editing && !leadAuditor) {
      this.formError.set('Lead auditor name is required.');
      return;
    }
    if (!startDate || !dueDate) {
      this.formError.set('Planned start date and due date are required.');
      return;
    }
    if (dueDate < startDate) {
      this.formError.set('Due date must be on or after the planned start date.');
      return;
    }

    this.formSubmitting.set(true);
    this.formError.set(null);

    if (editing) {
      this.auditsService
        .update(editing.id, {
          title,
          scope,
          leadAuditorName: leadAuditor,
          plannedStartDate: startDate,
          dueDate,
          findings: findings || undefined,
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (res) => {
            this.formSubmitting.set(false);
            if (res && res.success) {
              this.showFormModal.set(false);
              this.editingAudit.set(null);
              this.showToast('success', `Audit ${editing.reference} updated.`);
              this.refreshAll();
            } else {
              this.formError.set(res?.message || 'Failed to update audit.');
            }
          },
          error: (err) => {
            this.formSubmitting.set(false);
            this.formError.set(this.extractErrorMessage(err, 'Failed to update audit.'));
          },
        });
    } else {
      this.auditsService
        .create({
          title,
          scope,
          leadAuditorName: leadAuditor || undefined,
          plannedStartDate: startDate,
          dueDate,
          findings: findings || undefined,
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (res) => {
            this.formSubmitting.set(false);
            if (res && res.success) {
              this.showFormModal.set(false);
              this.currentPage.set(1);
              this.showToast('success', 'Compliance audit created and logged to Audit Trail.');
              this.refreshAll();
            } else {
              this.formError.set(res?.message || 'Failed to create audit.');
            }
          },
          error: (err) => {
            this.formSubmitting.set(false);
            this.formError.set(this.extractErrorMessage(err, 'Failed to create audit.'));
          },
        });
    }
  }

  // ==================== STATUS TRANSITIONS ====================

  startAudit(audit: ComplianceAuditDto): void {
    if (!this.canEdit() || audit.status !== 'Planned' || this.startingAuditId()) return;

    this.startingAuditId.set(audit.id);
    this.auditsService
      .updateStatus(audit.id, { status: 'In Progress' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.startingAuditId.set(null);
          if (res && res.success) {
            this.showToast('success', `Audit ${audit.reference} is now In Progress.`);
            this.refreshAll();
          } else {
            this.showToast('error', res?.message || 'Failed to start audit.');
          }
        },
        error: (err) => {
          this.startingAuditId.set(null);
          this.showToast('error', this.extractErrorMessage(err, 'Failed to start audit.'));
        },
      });
  }

  openCompleteModal(audit: ComplianceAuditDto): void {
    if (!this.canComplete() || audit.status !== 'In Progress') return;
    this.completeTarget.set(audit);
    this.completeFindings.set(audit.findings ?? '');
    this.completeError.set(null);
    this.completeSubmitting.set(false);
    this.showCompleteModal.set(true);
  }

  closeCompleteModal(): void {
    if (this.completeSubmitting()) return;
    this.showCompleteModal.set(false);
    this.completeTarget.set(null);
    this.completeError.set(null);
  }

  submitComplete(): void {
    const target = this.completeTarget();
    if (!target) return;

    const findings = this.completeFindings().trim();
    if (!findings) {
      this.completeError.set('Findings are required to complete an audit.');
      return;
    }

    this.completeSubmitting.set(true);
    this.completeError.set(null);

    this.auditsService
      .updateStatus(target.id, {
        status: 'Completed',
        findings,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.completeSubmitting.set(false);
          if (res && res.success) {
            this.showCompleteModal.set(false);
            this.completeTarget.set(null);
            this.showToast('success', `Audit ${target.reference} marked as Completed.`);
            this.refreshAll();
          } else {
            this.completeError.set(res?.message || 'Failed to complete audit.');
          }
        },
        error: (err) => {
          this.completeSubmitting.set(false);
          this.completeError.set(this.extractErrorMessage(err, 'Failed to complete audit.'));
        },
      });
  }

  // ==================== DETAIL MODAL ====================

  openDetailModal(audit: ComplianceAuditDto): void {
    this.showDetailModal.set(true);
    this.detailLoading.set(true);
    this.detailError.set(null);
    this.selectedDetail.set(null);

    this.auditsService
      .getById(audit.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.detailLoading.set(false);
          if (res && res.success && res.data) {
            this.selectedDetail.set(res.data);
          } else {
            this.detailError.set(res?.message || 'Unable to load audit details.');
          }
        },
        error: (err) => {
          this.detailLoading.set(false);
          this.detailError.set(this.extractErrorMessage(err, 'Failed to load audit details.'));
        },
      });
  }

  closeDetailModal(): void {
    this.showDetailModal.set(false);
    this.selectedDetail.set(null);
    this.detailError.set(null);
  }

  // ==================== HELPERS ====================

  isOverdue(audit: ComplianceAuditDto): boolean {
    if (audit.status === 'Completed') return false;
    if (audit.isOverdue) return true;
    const due = this.toInputDate(audit.dueDate);
    return !!due && due < this.todayIsoDate();
  }

  formatDate(value?: string | null): string {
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

  formatDateTime(value?: string | null): string {
    if (!value) return '—';
    try {
      const str = String(value).trim();
      const iso =
        str.endsWith('Z') || str.includes('+') || (str.includes('T') && str.lastIndexOf('-') > 10)
          ? str
          : `${str}Z`;
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return str;
      return new Intl.DateTimeFormat('en-US', {
        timeZone: 'Africa/Nairobi',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date);
    } catch {
      return String(value);
    }
  }

  private toInputDate(value?: string | null): string {
    if (!value) return '';
    return String(value).slice(0, 10);
  }

  private todayIsoDate(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private showToast(type: 'success' | 'error', message: string): void {
    if (this.notificationTimer) {
      clearTimeout(this.notificationTimer);
    }
    this.notification.set({ type, message });
    this.notificationTimer = setTimeout(() => {
      this.notification.set(null);
    }, 4500);
  }

  dismissNotification(): void {
    this.notification.set(null);
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      const status = typeof e['status'] === 'number' ? e['status'] : undefined;
      if (status === 401) return 'Session expired. Please log in again.';
      if (status === 403) return 'You do not have permission to perform this audit action.';
      if (status === 0) return 'Unable to connect to the server. Please check your connection.';
      if (status === 404) return 'The requested audit was not found.';

      const rawBody = e['error'];
      if (typeof rawBody === 'string' && rawBody.trim() && !rawBody.startsWith('Http failure')) {
        return rawBody.trim();
      }

      const body = rawBody as Record<string, unknown> | undefined;
      if (body && typeof body === 'object') {
        const errorsField = body['Errors'] ?? body['errors'];
        if (Array.isArray(errorsField) && errorsField.length > 0) {
          return errorsField.map((item) => String(item)).join(' ');
        }
        if (errorsField && typeof errorsField === 'object') {
          const dictMessages = Object.values(errorsField as Record<string, unknown>)
            .flatMap((val) => (Array.isArray(val) ? val : [val]))
            .map((val) => String(val).trim())
            .filter(Boolean);
          if (dictMessages.length > 0) {
            return dictMessages.join(' ');
          }
        }
        const msgField = body['Message'] ?? body['message'] ?? body['title'];
        if (typeof msgField === 'string' && msgField.trim()) {
          return msgField.trim();
        }
      }
    }
    return fallback;
  }
}
