import { Component, DestroyRef, signal, computed, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ReceivingNoteService,
  AssignableInspectorDto,
  GrnInspectorAssignmentDto,
} from '../../receiving-notes/services/receiving-note.service';
import { InspectionsService } from '../../../../core/services/inspections.service';
import { SignalRService } from '../../../../core/services/signalr.service';
import { CurrentUserService } from '../../../../core/services/current-user.service';
import { EmployeesService } from '../../../../core/services/employees.service';

export interface InspectionChecklist {
  packaging: boolean;
  physicalCondition: boolean;
  serialNumbers: boolean;
  accessories: boolean;
  powerOnTest: boolean;
}

export interface InspectItem {
  itemId?: string;
  itemName: string;
  quantity: number;
  batchNumber: string;
  status: string;
}

export interface PendingInspection {
  id: string;
  grnNumber: string;
  supplierName: string;
  receivedDate: string;
  priority: 'High' | 'Medium' | 'Low';
  itemsToInspect: number;
  items: InspectItem[];
  status: 'Pending' | 'In Progress';
  assignedInspector?: string;
  assignedRole?: string;
}

export interface InspectFormItem extends InspectItem {
  result: 'Pass' | 'Fail' | 'Partial';
  comments: string;
  checklist: InspectionChecklist;
}

export interface InspectForm {
  inspectorName: string;
  inspectionDate: string;
  items: InspectFormItem[];
  disposition: string;
  generalComments: string;
}

@Component({
  selector: 'app-pending-inspection',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './pending-inspection.component.html',
  styleUrls: ['./pending-inspection.component.scss'],
})
export class PendingInspectionComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly receivingNoteService = inject(ReceivingNoteService);
  private readonly inspectionsService = inject(InspectionsService);
  private readonly signalRService = inject(SignalRService);
  private readonly currentUserService = inject(CurrentUserService);
  private readonly employeesService = inject(EmployeesService);
  private readonly destroyRef = inject(DestroyRef);

  defaultInspectorName = signal('');

  searchTerm = signal('');
  priorityFilter = signal('All');
  currentPage = signal(1);
  rowsPerPage = signal(10);
  loading = signal(false);
  error = signal<string | null>(null);

  pendingInspections = signal<PendingInspection[]>([]);
  totalItems = signal(0);

  selectedIds = signal<Set<string>>(new Set());

  showInspectModal = signal(false);
  selectedInspection = signal<PendingInspection | null>(null);
  inspectForm = signal<InspectForm | null>(null);

  showDeleteConfirm = signal(false);
  deleteTarget = signal<PendingInspection | null>(null);

  // Assign Inspector (Manager / StoreKeeper)
  assignableInspectors = signal<AssignableInspectorDto[]>([]);
  showAssignModal = signal(false);
  assignTarget = signal<PendingInspection | null>(null);
  assignRoleFilter = signal<'All' | 'Manager' | 'StoreKeeper'>('All');
  selectedAssigneeUserId = signal('');
  assignNotes = signal('');
  assigning = signal(false);
  canAssignInspector = computed(() => !this.router.url.startsWith('/storekeeper'));

  filteredAssignableInspectors = computed(() => {
    const roleFilter = this.assignRoleFilter();
    return this.assignableInspectors().filter(
      (u) => roleFilter === 'All' || u.role.toLowerCase() === roleFilter.toLowerCase(),
    );
  });

  notification = signal<{ type: 'success' | 'error'; message: string } | null>(null);

  summaryStats = computed(() => {
    const all = this.pendingInspections();
    return {
      total: all.length,
      highPriority: all.filter(p => p.priority === 'High').length,
      mediumPriority: all.filter(p => p.priority === 'Medium').length,
      lowPriority: all.filter(p => p.priority === 'Low').length,
      inProgress: all.filter(p => p.status === 'In Progress').length,
    };
  });

  filteredPending = computed(() => {
    let result = [...this.pendingInspections()];
    const q = this.searchTerm().toLowerCase().trim();
    if (q) {
      result = result.filter(p =>
        p.grnNumber.toLowerCase().includes(q) ||
        p.supplierName.toLowerCase().includes(q)
      );
    }
    if (this.priorityFilter() !== 'All') {
      result = result.filter(p => p.priority === this.priorityFilter());
    }
    return result;
  });

  pagedPending = computed(() => {
    const start = (this.currentPage() - 1) * this.rowsPerPage();
    return this.filteredPending().slice(start, start + this.rowsPerPage());
  });

  totalPages = computed(() => Math.max(1, Math.ceil(this.filteredPending().length / this.rowsPerPage())));

  displayRange = computed(() => {
    const total = this.filteredPending().length;
    if (total === 0) return { start: 0, end: 0 };
    const start = (this.currentPage() - 1) * this.rowsPerPage() + 1;
    const end = Math.min(this.currentPage() * this.rowsPerPage(), total);
    return { start, end };
  });

  ngOnInit(): void {
    this.resolveDefaultInspectorName();
    this.loadData();
    this.loadAssignableInspectors();
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (['ReceivingNote', 'Inspection', 'InventoryStock'].includes(evt.entityType)) {
          this.loadData();
        }
        if (evt.entityType === 'User') {
          this.loadAssignableInspectors();
        }
      });
  }

  private resolveDefaultInspectorName(): void {
    const user = this.currentUserService.getCurrentUserValue();
    const initial = user?.fullName?.trim() || user?.username?.trim() || '';
    if (initial) {
      this.defaultInspectorName.set(initial);
    }
    this.employeesService.getAll({ pageNumber: 1, pageSize: 200 }).pipe(catchError(() => of(null))).subscribe((res: any) => {
      const list = Array.isArray(res?.data?.items) ? res.data.items : (Array.isArray(res?.data) ? res.data : []);
      const email = (user?.email || '').trim().toLowerCase();
      const uname = (user?.username || '').trim().toLowerCase();
      const matched = list.find((e: any) =>
        (email && String(e.email || '').trim().toLowerCase() === email) ||
        (uname && String(e.fullName || '').trim().toLowerCase() === uname)
      );
      if (matched?.fullName?.trim()) {
        this.defaultInspectorName.set(matched.fullName.trim());
      } else if (!this.defaultInspectorName() && user?.username) {
        this.defaultInspectorName.set(user.username);
      }
    });
  }

  private loadAssignableInspectors(): void {
    this.receivingNoteService.getAssignableInspectors().subscribe({
      next: (res) => this.assignableInspectors.set(Array.isArray(res?.data) ? res.data : []),
      error: () => this.assignableInspectors.set([]),
    });
  }

  loadData(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({
      notesRes: this.receivingNoteService.getAll({ status: 'PendingInspection', pageNumber: 1, pageSize: 200 }),
      assignRes: this.receivingNoteService.getAssignments().pipe(catchError(() => of({ success: true, data: [] as GrnInspectorAssignmentDto[] }))),
    }).subscribe({
      next: ({ notesRes, assignRes }) => {
        const assignMap = new Map<string, GrnInspectorAssignmentDto>();
        for (const a of (assignRes?.data ?? [])) {
          if (a.receivingNoteId) {
            assignMap.set(String(a.receivingNoteId).toLowerCase(), a);
          }
        }
        const list = Array.isArray(notesRes?.data) ? notesRes.data : [];
        const mapped: PendingInspection[] = list.map((d: any) => {
          const assign = assignMap.get(String(d.id).toLowerCase());
          return {
            id: String(d.id),
            grnNumber: d.grnNumber || d.noteNumber || `GRN-${String(d.id).slice(0, 8)}`,
            supplierName: d.supplierName || 'Unknown',
            receivedDate: d.receivedDate || d.receivingDate || '',
            priority: 'Medium' as const,
            itemsToInspect: Number(d.itemCount ?? d.totalItems ?? d.totalQuantity ?? 0),
            items: Array.isArray(d.items) ? d.items.map((it: any) => ({
              itemId: it.itemId,
              itemName: it.itemName || 'Item',
              quantity: Number(it.receivedQuantity ?? it.quantity ?? 1),
              batchNumber: it.sku || '',
              status: 'Pending',
            })) : [],
            status: 'Pending' as const,
            assignedInspector: assign?.assigneeName,
            assignedRole: assign?.assigneeRole,
          };
        });
        this.pendingInspections.set(mapped);
        this.totalItems.set(mapped.length);
        this.loading.set(false);
      },
      error: () => {
        this.pendingInspections.set([]);
        this.totalItems.set(0);
        this.error.set('Could not load pending inspections from server.');
        this.loading.set(false);
      }
    });
  }

  onSearch(e: Event): void {
    this.searchTerm.set((e.target as HTMLInputElement).value);
    this.currentPage.set(1);
  }

  onPriorityFilter(e: Event): void {
    this.priorityFilter.set((e.target as HTMLSelectElement).value);
    this.currentPage.set(1);
  }

  onRowsPerPageChange(e: Event): void {
    this.rowsPerPage.set(+(e.target as HTMLSelectElement).value);
    this.currentPage.set(1);
  }

  resetFilters(): void {
    this.searchTerm.set('');
    this.priorityFilter.set('All');
    this.currentPage.set(1);
  }

  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
    }
  }

  isSelected(id: string): boolean {
    return this.selectedIds().has(id);
  }

  toggleSelect(id: string): void {
    const next = new Set(this.selectedIds());
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.selectedIds.set(next);
  }

  selectAll(e: Event): void {
    const checked = (e.target as HTMLInputElement).checked;
    if (!checked) {
      this.selectedIds.set(new Set());
      return;
    }
    this.selectedIds.set(new Set(this.pagedPending().map(p => p.id)));
  }

  clearSelection(): void {
    this.selectedIds.set(new Set());
  }

  bulkInspect(): void {
    const ids = [...this.selectedIds()];
    if (!ids.length) return;
    const first = this.pendingInspections().find(p => p.id === ids[0]);
    if (first) {
      this.startInspection(first);
    }
  }

  bulkRelease(): void {
    const ids = [...this.selectedIds()];
    if (!ids.length) return;
    forkJoin(ids.map(id => this.receivingNoteService.approve(id))).subscribe({
      next: () => {
        this.signalRService.notifyLocalChange('ReceivingNote', 'updated');
        this.signalRService.notifyLocalChange('InventoryStock', 'updated');
        this.notification.set({ type: 'success', message: `${ids.length} GRN(s) approved for release.` });
        this.selectedIds.set(new Set());
        this.autoDismissNotification();
        this.loadData();
      },
      error: (err: any) => {
        this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to release selected GRNs.' });
        this.autoDismissNotification();
      }
    });
  }

  startInspection(inspection: PendingInspection): void {
    const openModalWithItems = (items: InspectItem[]) => {
      const updated = { ...inspection, items };
      this.selectedInspection.set(updated);
      const today = new Date().toISOString().split('T')[0];
      const formItems: InspectFormItem[] = items.map(item => ({
        ...item,
        result: 'Pass' as const,
        comments: '',
        checklist: {
          packaging: true,
          physicalCondition: true,
          serialNumbers: true,
          accessories: true,
          powerOnTest: true,
        },
      }));
      const defaultInspector = inspection.assignedInspector?.trim() || this.defaultInspectorName().trim();
      this.inspectForm.set({
        inspectorName: defaultInspector,
        inspectionDate: today,
        items: formItems,
        disposition: 'Released to stock',
        generalComments: '',
      });
      this.showInspectModal.set(true);
    };

    if (inspection.items.length > 0 && inspection.items.every(i => i.itemId)) {
      openModalWithItems(inspection.items);
      return;
    }

    this.receivingNoteService.getById(inspection.id).subscribe({
      next: (res: any) => {
        const rawItems = Array.isArray(res?.data?.items) ? res.data.items : [];
        const detailed: InspectItem[] = rawItems.map((it: any) => ({
          itemId: it.itemId,
          itemName: it.itemName || 'Item',
          quantity: Number(it.receivedQuantity ?? it.quantity ?? 1),
          batchNumber: it.sku || '',
          status: 'Pending',
        }));
        openModalWithItems(detailed);
      },
      error: () => openModalWithItems(inspection.items),
    });
  }

  closeInspectModal(): void {
    this.showInspectModal.set(false);
    this.selectedInspection.set(null);
    this.inspectForm.set(null);
  }

  onInspectorNameChange(e: Event): void {
    const value = (e.target as HTMLInputElement).value;
    this.inspectForm.update(f => f ? { ...f, inspectorName: value } : null);
  }

  onInspectionDateChange(e: Event): void {
    const value = (e.target as HTMLInputElement).value;
    this.inspectForm.update(f => f ? { ...f, inspectionDate: value } : null);
  }

  onGeneralCommentsChange(e: Event): void {
    const value = (e.target as HTMLTextAreaElement).value;
    this.inspectForm.update(f => f ? { ...f, generalComments: value } : null);
  }

  onDispositionChange(disposition: string): void {
    this.inspectForm.update(f => f ? { ...f, disposition } : null);
  }

  onChecklistChange(itemIndex: number, field: keyof InspectionChecklist, e: Event): void {
    const checked = (e.target as HTMLInputElement).checked;
    this.inspectForm.update(f => {
      if (!f) return null;
      const items = [...f.items];
      items[itemIndex] = {
        ...items[itemIndex],
        checklist: { ...items[itemIndex].checklist, [field]: checked },
      };
      return { ...f, items };
    });
  }

  onItemResultChange(itemIndex: number, result: 'Pass' | 'Fail' | 'Partial'): void {
    this.inspectForm.update(f => {
      if (!f) return null;
      const items = [...f.items];
      items[itemIndex] = { ...items[itemIndex], result };
      return { ...f, items };
    });
  }

  onItemCommentsChange(itemIndex: number, e: Event): void {
    const value = (e.target as HTMLInputElement).value;
    this.inspectForm.update(f => {
      if (!f) return null;
      const items = [...f.items];
      items[itemIndex] = { ...items[itemIndex], comments: value };
      return { ...f, items };
    });
  }

  saveInspection(): void {
    const inspection = this.selectedInspection();
    const form = this.inspectForm();
    if (!inspection || !form) return;

    const validItems = form.items.filter(i => i.itemId);
    if (validItems.length > 0) {
      this.inspectionsService.create({
        receivingNoteId: inspection.id,
        deviationNotes: form.generalComments || form.disposition || '',
        items: validItems.map(i => ({
          itemId: i.itemId!,
          receivedQuantity: i.quantity,
          acceptedQuantity: i.result === 'Fail' ? 0 : i.quantity,
          rejectedQuantity: i.result === 'Fail' ? i.quantity : 0,
          remarks: i.comments || form.disposition || '',
        })),
      }).subscribe({
        next: (res) => {
          if (res.success !== false) {
            this.signalRService.notifyLocalChange('Inspection', 'created', String(res.data ?? ''));
            this.signalRService.notifyLocalChange('ReceivingNote', 'updated', inspection.id);
            this.signalRService.notifyLocalChange('InventoryStock', 'updated');
            this.notification.set({ type: 'success', message: `Inspection saved for ${inspection.grnNumber}` });
            this.closeInspectModal();
            this.autoDismissNotification();
            this.loadData();
          } else {
            this.notification.set({ type: 'error', message: res.message || 'Inspection submission failed.' });
            this.autoDismissNotification();
          }
        },
        error: (err: any) => {
          this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to save inspection on server.' });
          this.autoDismissNotification();
        }
      });
    } else {
      this.receivingNoteService.approve(inspection.id).subscribe({
        next: () => {
          this.signalRService.notifyLocalChange('ReceivingNote', 'updated', inspection.id);
          this.signalRService.notifyLocalChange('InventoryStock', 'updated');
          this.notification.set({ type: 'success', message: `${inspection.grnNumber} approved.` });
          this.closeInspectModal();
          this.autoDismissNotification();
          this.loadData();
        },
        error: (err: any) => {
          this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to save inspection on server.' });
          this.autoDismissNotification();
        }
      });
    }
  }

  viewGrn(id: string): void {
    if (this.router.url.startsWith('/storekeeper')) {
      void this.router.navigate(['/storekeeper/receiving/grn'], { queryParams: { id } });
      return;
    }
    const found = this.pendingInspections().find((p) => p.id === id);
    if (found) {
      this.startInspection(found);
    }
  }

  openAssignModal(item: PendingInspection): void {
    this.assignTarget.set(item);
    this.assignRoleFilter.set('All');
    const first = this.assignableInspectors()[0];
    this.selectedAssigneeUserId.set(first?.userId || '');
    this.assignNotes.set('');
    this.showAssignModal.set(true);
  }

  closeAssignModal(): void {
    this.showAssignModal.set(false);
    this.assignTarget.set(null);
  }

  onAssignRoleFilterChange(role: 'All' | 'Manager' | 'StoreKeeper'): void {
    this.assignRoleFilter.set(role);
    const list = this.filteredAssignableInspectors();
    if (list.length > 0 && !list.some((u) => u.userId === this.selectedAssigneeUserId())) {
      this.selectedAssigneeUserId.set(list[0].userId);
    }
  }

  confirmAssignInspector(): void {
    const target = this.assignTarget();
    const userId = this.selectedAssigneeUserId();
    if (!target || !userId) return;
    const user = this.assignableInspectors().find((u) => u.userId === userId);
    this.assigning.set(true);
    this.receivingNoteService.assignInspector(target.id, {
      assigneeUserId: userId,
      assigneeName: user?.fullName || user?.username || 'Inspector',
      assigneeRole: user?.role || 'Inspector',
      notes: this.assignNotes(),
    }).subscribe({
      next: (res) => {
        this.assigning.set(false);
        this.closeAssignModal();
        this.signalRService.notifyLocalChange('ReceivingNote', 'updated', target.id);
        this.notification.set({
          type: 'success',
          message: res.message || `Assigned ${user?.fullName || 'inspector'} to ${target.grnNumber}.`,
        });
        this.autoDismissNotification();
        this.loadData();
      },
      error: (err: any) => {
        this.assigning.set(false);
        this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to assign inspector.' });
        this.autoDismissNotification();
      },
    });
  }

  confirmReturnToSupplier(inspection: PendingInspection): void {
    this.deleteTarget.set(inspection);
    this.showDeleteConfirm.set(true);
  }

  cancelReturnToSupplier(): void {
    this.showDeleteConfirm.set(false);
    this.deleteTarget.set(null);
  }

  executeReturnToSupplier(): void {
    const target = this.deleteTarget();
    if (!target) return;
    this.receivingNoteService.returnToSupplier(target.id).subscribe({
      next: () => {
        this.signalRService.notifyLocalChange('ReceivingNote', 'updated', target.id);
        this.notification.set({ type: 'success', message: `${target.grnNumber} marked as Return to Supplier` });
        this.cancelReturnToSupplier();
        this.autoDismissNotification();
        this.loadData();
      },
      error: (err: any) => {
        this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to mark return to supplier.' });
        this.cancelReturnToSupplier();
        this.autoDismissNotification();
      }
    });
  }

  private autoDismissNotification(): void {
    setTimeout(() => this.notification.set(null), 4000);
  }

  dismissNotification(): void {
    this.notification.set(null);
  }
}
