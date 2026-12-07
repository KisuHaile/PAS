import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ReceivingNoteService,
  ReceivingNoteDto,
  AssignableInspectorDto,
  GrnInspectorAssignmentDto,
} from '../../receiving-notes/services/receiving-note.service';
import { InspectionsService } from '../../../../core/services/inspections.service';
import { SuppliersService } from '../../../../core/services/suppliers.service';
import { ApiService } from '../../../../core/services/api.service';
import { SignalRService } from '../../../../core/services/signalr.service';
import { CurrentUserService } from '../../../../core/services/current-user.service';
import { normalizePasListResponse } from '../../../../core/utils/pas-api-json.util';

interface GrnItem {
  itemId?: string;
  itemName: string;
  quantity: number;
  unit: string;
  received: number;
  unitPrice?: number;
}

interface GrnRecord {
  id: string;
  grnNumber: string;
  grnDate: string;
  supplierName: string;
  supplierId: string;
  poNumber: string;
  deliveryNoteNumber: string;
  receivedBy: string;
  items: GrnItem[];
  status: 'Pending Inspection' | 'Passed' | 'Failed' | 'Partially Received';
  totalValue: number;
  notes: string;
  createdAt: string;
  assignedInspector?: string;
  assignedRole?: string;
}

interface CreateForm {
  grnNumber: string;
  grnDate: string;
  supplierName: string;
  supplierId: string;
  poNumber: string;
  deliveryNoteNumber: string;
  receivedBy: string;
  items: GrnItem[];
  notes: string;
}

@Component({
  selector: 'app-grn',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './grn.component.html',
  styleUrls: ['./grn.component.scss'],
})
export class GrnComponent implements OnInit {
  private readonly receivingNotes = inject(ReceivingNoteService);
  private readonly inspectionsService = inject(InspectionsService);
  private readonly suppliersService = inject(SuppliersService);
  private readonly apiService = inject(ApiService);
  private readonly signalRService = inject(SignalRService);
  private readonly currentUserService = inject(CurrentUserService);
  private readonly destroyRef = inject(DestroyRef);

  suppliersList = signal<{ id: string; name: string }[]>([]);
  catalogItems = signal<{ id: string; name: string; unit: string; unitPrice: number }[]>([]);
  assignableInspectors = signal<AssignableInspectorDto[]>([]);
  assignmentsMap = signal<Map<string, GrnInspectorAssignmentDto>>(new Map());

  searchTerm = signal('');
  statusFilter = signal('All');
  supplierFilter = signal('All');
  currentPage = signal(1);
  rowsPerPage = signal(10);
  loading = signal(false);
  error = signal<string | null>(null);

  allNotes = signal<GrnRecord[]>([]);

  readonly statuses = ['All', 'Pending Inspection', 'Passed', 'Failed', 'Partially Received'];

  uniqueSuppliers = computed(() => {
    const seen = new Set<string>();
    return this.allNotes().filter(g => {
      if (seen.has(g.supplierName)) return false;
      seen.add(g.supplierName);
      return true;
    }).map(g => g.supplierName).sort();
  });

  summaryStats = computed(() => {
    const all = this.allNotes();
    const itemsCount = all.reduce((acc, g) => acc + g.items.reduce((s, i) => s + i.quantity, 0), 0);
    const thisWeek = all.filter(g => {
      const d = new Date(g.grnDate);
      const now = new Date();
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() - now.getDay());
      weekStart.setHours(0, 0, 0, 0);
      return d >= weekStart;
    }).length;
    return {
      total: all.length,
      totalItems: itemsCount,
      pendingCount: all.filter(g => g.status === 'Pending Inspection').length,
      passedCount: all.filter(g => g.status === 'Passed').length,
      failedCount: all.filter(g => g.status === 'Failed').length,
      thisWeekCount: thisWeek,
      totalValue: all.reduce((s, g) => s + g.totalValue, 0),
    };
  });

  filteredGRNs = computed(() => {
    const search = this.searchTerm().toLowerCase();
    const status = this.statusFilter();
    const supplier = this.supplierFilter();
    return this.allNotes().filter(g => {
      const matchesSearch = !search || g.grnNumber.toLowerCase().includes(search) || g.supplierName.toLowerCase().includes(search);
      const matchesStatus = status === 'All' || g.status === status;
      const matchesSupplier = supplier === 'All' || g.supplierName === supplier;
      return matchesSearch && matchesStatus && matchesSupplier;
    });
  });

  pagedGRNs = computed(() => {
    const start = (this.currentPage() - 1) * this.rowsPerPage();
    return this.filteredGRNs().slice(start, start + this.rowsPerPage());
  });

  totalPages = computed(() => Math.max(1, Math.ceil(this.filteredGRNs().length / this.rowsPerPage())));

  displayRange = computed(() => {
    const total = this.filteredGRNs().length;
    if (total === 0) return { start: 0, end: 0 };
    const start = (this.currentPage() - 1) * this.rowsPerPage() + 1;
    const end = Math.min(this.currentPage() * this.rowsPerPage(), total);
    return { start, end };
  });

  showDetailModal = signal(false);
  selectedGrn = signal<GrnRecord | null>(null);

  showCreateModal = signal(false);
  createForm = signal<CreateForm>({
    grnNumber: '',
    grnDate: new Date().toISOString().split('T')[0],
    supplierName: '',
    supplierId: '',
    poNumber: '',
    deliveryNoteNumber: '',
    receivedBy: '',
    items: [{ itemName: '', quantity: 1, unit: 'pcs', received: 1 }],
    notes: '',
  });

  showDeleteConfirm = signal(false);
  deleteTargetGrn = signal<GrnRecord | null>(null);

  // Assign Manager / StoreKeeper Modal
  showAssignModal = signal(false);
  assignTargetGrn = signal<GrnRecord | null>(null);
  assignRoleFilter = signal<'All' | 'Manager' | 'StoreKeeper'>('All');
  selectedAssigneeUserId = signal('');
  assignNotes = signal('');
  assigning = signal(false);

  filteredAssignableInspectors = computed(() => {
    const roleFilter = this.assignRoleFilter();
    return this.assignableInspectors().filter(
      (u) => roleFilter === 'All' || u.role.toLowerCase() === roleFilter.toLowerCase(),
    );
  });

  // Direct Admin Inspection Modal
  showInspectModal = signal(false);
  inspectTargetGrn = signal<GrnRecord | null>(null);
  inspectItemsForm = signal<{ itemId?: string; itemName: string; received: number; accepted: number; rejected: number; remarks: string }[]>([]);
  inspectDeviationNotes = signal('');
  inspectSaving = signal(false);

  notification = signal<{ type: 'success' | 'error'; message: string } | null>(null);

  ngOnInit(): void {
    this.loadGrns();
    this.loadSuppliersAndItems();
    this.loadAssignableInspectors();
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (['ReceivingNote', 'Inspection', 'InventoryStock', 'Supplier', 'ItemMaster', 'User'].includes(evt.entityType)) {
          this.loadGrns();
          if (evt.entityType === 'Supplier' || evt.entityType === 'ItemMaster') {
            this.loadSuppliersAndItems();
          }
          if (evt.entityType === 'User') {
            this.loadAssignableInspectors();
          }
        }
      });
  }

  private loadAssignableInspectors(): void {
    this.receivingNotes.getAssignableInspectors().subscribe({
      next: (res) => {
        this.assignableInspectors.set(Array.isArray(res?.data) ? res.data : []);
      },
      error: () => this.assignableInspectors.set([]),
    });
  }

  private loadSuppliersAndItems(): void {
    this.suppliersService.getAll().subscribe({
      next: (res: any) => {
        const list = Array.isArray(res?.data) ? res.data : (res?.data?.items ?? []);
        this.suppliersList.set(list.map((s: any) => ({ id: String(s.id), name: s.supplierName || s.name || 'Supplier' })));
      },
      error: () => {}
    });
    this.apiService.get<unknown>('ItemMasters', { pageNumber: 1, pageSize: 500 }).subscribe({
      next: (raw) => {
        const norm = normalizePasListResponse<any>(raw);
        this.catalogItems.set((norm.data ?? []).map((i: any) => ({
          id: String(i.id),
          name: i.itemName || i.name || 'Item',
          unit: i.unitOfMeasure || 'pcs',
          unitPrice: Number(i.unitPrice || i.standardCost || 0)
        })));
      },
      error: () => {}
    });
  }

  loadGrns(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({
      notesRes: this.receivingNotes.getAll({ pageNumber: 1, pageSize: 200 }),
      assignRes: this.receivingNotes.getAssignments().pipe(catchError(() => of({ success: true, data: [] as GrnInspectorAssignmentDto[] }))),
    }).subscribe({
      next: ({ notesRes, assignRes }) => {
        const assignMap = new Map<string, GrnInspectorAssignmentDto>();
        for (const a of (assignRes?.data ?? [])) {
          if (a.receivingNoteId) {
            assignMap.set(String(a.receivingNoteId).toLowerCase(), a);
          }
        }
        this.assignmentsMap.set(assignMap);

        if (notesRes.success !== false) {
          const rows = Array.isArray(notesRes.data) ? notesRes.data : [];
          this.allNotes.set(this.mapDtoToRecords(rows, assignMap));
        } else {
          this.allNotes.set([]);
          this.error.set(notesRes.message || 'Failed to load GRNs.');
        }
        this.loading.set(false);
      },
      error: () => {
        this.allNotes.set([]);
        this.error.set('Could not load receiving notes from server.');
        this.loading.set(false);
      },
    });
  }

  private mapDtoToRecords(dtos: ReceivingNoteDto[], assignMap: Map<string, GrnInspectorAssignmentDto>): GrnRecord[] {
    return dtos.map((d: any) => {
      const assign = assignMap.get(String(d.id).toLowerCase());
      return {
        id: d.id,
        grnNumber: d.grnNumber || d.noteNumber || `GRN-${String(d.id).slice(0, 8)}`,
        grnDate: d.receivedDate || d.receivingDate || new Date().toISOString(),
        supplierName: d.supplierName || 'Unknown',
        supplierId: d.supplierId || '',
        poNumber: d.poNumber || '',
        deliveryNoteNumber: d.deliveryNoteNumber || '',
        receivedBy: d.receivedBy || d.receivedByName || '—',
        items: Array.isArray(d.items) && d.items.length > 0 ? d.items.map((it: any) => ({
          itemId: it.itemId,
          itemName: it.itemName || it.name || 'Item',
          quantity: it.receivedQuantity ?? it.quantity ?? 1,
          unit: it.unitOfMeasure || it.unit || 'pcs',
          received: it.receivedQuantity ?? it.received ?? 0,
        })) : [{ itemName: `${d.itemCount ?? d.totalItems ?? 0} item(s)`, quantity: d.totalQuantity || 0, unit: 'pcs', received: d.totalQuantity || 0 }],
        status: this.mapStatus(d.status),
        totalValue: Number(d.totalValue ?? 0),
        notes: d.remarks || '',
        createdAt: d.receivedDate || d.receivingDate || new Date().toISOString(),
        assignedInspector: assign?.assigneeName,
        assignedRole: assign?.assigneeRole,
      };
    });
  }

  private mapStatus(api: string | undefined): GrnRecord['status'] {
    const s = (api || '').toLowerCase();
    if (s.includes('fail') || s.includes('reject')) return 'Failed';
    if (s.includes('pass') || s.includes('approv') || s.includes('complete') || s.includes('released')) return 'Passed';
    if (s.includes('partial')) return 'Partially Received';
    return 'Pending Inspection';
  }

  onSearch(value: string): void { this.searchTerm.set(value); this.currentPage.set(1); }
  onStatusFilter(value: string): void { this.statusFilter.set(value); this.currentPage.set(1); }
  onSupplierFilter(value: string): void { this.supplierFilter.set(value); this.currentPage.set(1); }
  onRowsPerPageChange(value: string): void { this.rowsPerPage.set(+value); this.currentPage.set(1); }

  resetFilters(): void {
    this.searchTerm.set('');
    this.statusFilter.set('All');
    this.supplierFilter.set('All');
    this.currentPage.set(1);
  }

  goToPage(page: number): void { this.currentPage.set(page); }

  openDetailModal(grn: GrnRecord): void {
    this.selectedGrn.set(grn);
    this.showDetailModal.set(true);
  }

  closeDetailModal(): void {
    this.showDetailModal.set(false);
    this.selectedGrn.set(null);
  }

  openAssignModal(grn: GrnRecord): void {
    this.assignTargetGrn.set(grn);
    this.assignRoleFilter.set('All');
    const existing = this.assignmentsMap().get(String(grn.id).toLowerCase());
    const first = this.assignableInspectors()[0];
    this.selectedAssigneeUserId.set(existing?.assigneeUserId || first?.userId || '');
    this.assignNotes.set(existing?.notes || '');
    this.showAssignModal.set(true);
  }

  closeAssignModal(): void {
    this.showAssignModal.set(false);
    this.assignTargetGrn.set(null);
  }

  onAssignRoleFilterChange(role: 'All' | 'Manager' | 'StoreKeeper'): void {
    this.assignRoleFilter.set(role);
    const list = this.filteredAssignableInspectors();
    if (list.length > 0 && !list.some((u) => u.userId === this.selectedAssigneeUserId())) {
      this.selectedAssigneeUserId.set(list[0].userId);
    }
  }

  confirmAssignInspector(): void {
    const grn = this.assignTargetGrn();
    const userId = this.selectedAssigneeUserId();
    if (!grn || !userId) {
      this.notification.set({ type: 'error', message: 'Please select a Manager or StoreKeeper to inspect this GRN.' });
      this.autoDismissNotification();
      return;
    }
    const user = this.assignableInspectors().find((u) => u.userId === userId);
    this.assigning.set(true);
    this.receivingNotes.assignInspector(grn.id, {
      assigneeUserId: userId,
      assigneeName: user?.fullName || user?.username || 'Inspector',
      assigneeRole: user?.role || 'Inspector',
      notes: this.assignNotes(),
    }).subscribe({
      next: (res) => {
        this.assigning.set(false);
        this.closeAssignModal();
        this.signalRService.notifyLocalChange('ReceivingNote', 'updated', grn.id);
        this.notification.set({
          type: 'success',
          message: res.message || `Assigned ${user?.fullName || 'inspector'} (${user?.role}) to inspect ${grn.grnNumber}.`,
        });
        this.autoDismissNotification();
        this.loadGrns();
      },
      error: (err: any) => {
        this.assigning.set(false);
        this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to assign inspector.' });
        this.autoDismissNotification();
      },
    });
  }

  openInspectModal(grn: GrnRecord): void {
    this.inspectTargetGrn.set(grn);
    this.inspectDeviationNotes.set('');
    const setItems = (items: { itemId?: string; itemName: string; received: number }[]) => {
      this.inspectItemsForm.set(items.map((it) => ({
        itemId: it.itemId,
        itemName: it.itemName,
        received: Math.max(1, Number(it.received || 1)),
        accepted: Math.max(1, Number(it.received || 1)),
        rejected: 0,
        remarks: 'Passed inspection',
      })));
      this.showInspectModal.set(true);
    };

    if (grn.items.length > 0 && grn.items.every((i) => i.itemId)) {
      setItems(grn.items.map((i) => ({ itemId: i.itemId, itemName: i.itemName, received: i.received || i.quantity })));
      return;
    }

    this.receivingNotes.getById(grn.id).subscribe({
      next: (res: any) => {
        const rawItems = Array.isArray(res?.data?.items) ? res.data.items : [];
        if (rawItems.length > 0) {
          setItems(rawItems.map((it: any) => ({
            itemId: it.itemId,
            itemName: it.itemName || 'Item',
            received: Number(it.receivedQuantity ?? it.quantity ?? 1),
          })));
        } else {
          setItems(grn.items.map((i) => ({ itemId: i.itemId, itemName: i.itemName, received: i.received || i.quantity })));
        }
      },
      error: () => setItems(grn.items.map((i) => ({ itemId: i.itemId, itemName: i.itemName, received: i.received || i.quantity }))),
    });
  }

  closeInspectModal(): void {
    this.showInspectModal.set(false);
    this.inspectTargetGrn.set(null);
    this.inspectItemsForm.set([]);
  }

  updateInspectAccepted(idx: number, acceptedRaw: number): void {
    this.inspectItemsForm.update((items) => {
      const next = [...items];
      const row = next[idx];
      if (!row) return items;
      const accepted = Math.max(0, Math.min(row.received, Math.floor(Number(acceptedRaw) || 0)));
      next[idx] = { ...row, accepted, rejected: row.received - accepted };
      return next;
    });
  }

  submitDirectInspection(): void {
    const grn = this.inspectTargetGrn();
    if (!grn) return;
    const validItems = this.inspectItemsForm().filter((i) => i.itemId);
    this.inspectSaving.set(true);
    if (validItems.length > 0) {
      this.inspectionsService.create({
        receivingNoteId: grn.id,
        deviationNotes: this.inspectDeviationNotes() || 'Inspected directly by Admin',
        items: validItems.map((i) => ({
          itemId: i.itemId!,
          receivedQuantity: i.received,
          acceptedQuantity: i.accepted,
          rejectedQuantity: i.rejected,
          remarks: i.remarks || '',
        })),
      }).subscribe({
        next: (res) => {
          this.inspectSaving.set(false);
          if (res.success !== false) {
            this.signalRService.notifyLocalChange('Inspection', 'created', String(res.data ?? ''));
            this.signalRService.notifyLocalChange('ReceivingNote', 'updated', grn.id);
            this.signalRService.notifyLocalChange('InventoryStock', 'updated');
            this.closeInspectModal();
            this.notification.set({ type: 'success', message: `Inspection completed for ${grn.grnNumber}.` });
            this.autoDismissNotification();
            this.loadGrns();
          } else {
            this.notification.set({ type: 'error', message: res.message || 'Inspection failed.' });
            this.autoDismissNotification();
          }
        },
        error: (err: any) => {
          this.inspectSaving.set(false);
          this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to save inspection.' });
          this.autoDismissNotification();
        },
      });
    } else {
      this.receivingNotes.approve(grn.id).subscribe({
        next: () => {
          this.inspectSaving.set(false);
          this.signalRService.notifyLocalChange('ReceivingNote', 'updated', grn.id);
          this.signalRService.notifyLocalChange('InventoryStock', 'updated');
          this.closeInspectModal();
          this.notification.set({ type: 'success', message: `${grn.grnNumber} inspected and approved.` });
          this.autoDismissNotification();
          this.loadGrns();
        },
        error: (err: any) => {
          this.inspectSaving.set(false);
          this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to approve GRN.' });
          this.autoDismissNotification();
        },
      });
    }
  }

  openCreateModal(): void {
    const cu = this.currentUserService.getCurrentUserValue();
    const defaultReceiver = cu?.fullName?.trim() || cu?.username?.trim() || '';
    this.createForm.set({
      grnNumber: `GRN-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
      grnDate: new Date().toISOString().split('T')[0],
      supplierName: '',
      supplierId: '',
      poNumber: '',
      deliveryNoteNumber: '',
      receivedBy: defaultReceiver,
      items: [{ itemName: '', quantity: 1, unit: 'pcs', received: 1 }],
      notes: '',
    });
    this.showCreateModal.set(true);
  }

  closeCreateModal(): void {
    this.showCreateModal.set(false);
    this.createForm.set({} as CreateForm);
  }

  createGrn(): void {
    const form = this.createForm();
    const matchedSup = this.suppliersList().find(s => s.id === form.supplierId || s.name.toLowerCase() === (form.supplierName || '').toLowerCase());
    const supplierId = form.supplierId || matchedSup?.id || '';
    const lineItems = form.items
      .filter(i => i.itemId || i.itemName.trim())
      .map(i => {
        const cat = this.catalogItems().find(c => c.id === i.itemId || c.name.toLowerCase() === i.itemName.toLowerCase());
        return {
          itemId: i.itemId || cat?.id || '',
          quantity: Number(i.received || i.quantity || 1),
          unitPrice: Number(i.unitPrice ?? cat?.unitPrice ?? 0),
        };
      })
      .filter(i => i.itemId);

    if (!form.grnNumber || !supplierId || lineItems.length === 0) {
      this.notification.set({ type: 'error', message: 'Please select a valid Supplier and at least one catalog Item.' });
      this.autoDismissNotification();
      return;
    }

    this.receivingNotes.create({
      grnNumber: form.grnNumber,
      supplierId,
      poNumber: form.poNumber || '',
      invoiceNumber: '',
      deliveryNoteNumber: form.deliveryNoteNumber || '',
      vehicleNumber: '',
      driverName: '',
      remarks: form.notes || '',
      items: lineItems,
    }).subscribe({
      next: (res) => {
        if (res.success !== false) {
          this.signalRService.notifyLocalChange('ReceivingNote', 'created', String(res.data ?? ''));
          this.showCreateModal.set(false);
          this.notification.set({ type: 'success', message: `GRN ${form.grnNumber} created successfully.` });
          this.autoDismissNotification();
          this.loadGrns();
        } else {
          this.notification.set({ type: 'error', message: res.message || 'Failed to create GRN.' });
          this.autoDismissNotification();
        }
      },
      error: (err: any) => {
        this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to create GRN on server.' });
        this.autoDismissNotification();
      }
    });
  }

  confirmDelete(grn: GrnRecord): void {
    this.deleteTargetGrn.set(grn);
    this.showDeleteConfirm.set(true);
  }

  cancelDelete(): void {
    this.showDeleteConfirm.set(false);
    this.deleteTargetGrn.set(null);
  }

  executeDelete(): void {
    const target = this.deleteTargetGrn();
    if (!target) return;
    this.receivingNotes.delete(target.id).subscribe({
      next: () => {
        this.signalRService.notifyLocalChange('ReceivingNote', 'deleted', target.id);
        this.notification.set({ type: 'success', message: `GRN ${target.grnNumber} deleted.` });
        this.autoDismissNotification();
        this.cancelDelete();
        this.loadGrns();
      },
      error: (err: any) => {
        this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to delete GRN.' });
        this.autoDismissNotification();
        this.cancelDelete();
      }
    });
  }

  updateCreateFormGrnNumber(value: string): void { this.createForm.update(f => ({ ...f, grnNumber: value })); }
  updateCreateFormGrnDate(value: string): void { this.createForm.update(f => ({ ...f, grnDate: value })); }
  updateCreateFormSupplierName(value: string): void {
    const sup = this.suppliersList().find(s => s.id === value || s.name === value);
    this.createForm.update(f => ({ ...f, supplierId: sup?.id || '', supplierName: sup?.name || value }));
  }
  updateCreateFormPoNumber(value: string): void { this.createForm.update(f => ({ ...f, poNumber: value })); }
  updateCreateFormDeliveryNote(value: string): void { this.createForm.update(f => ({ ...f, deliveryNoteNumber: value })); }
  updateCreateFormReceivedBy(value: string): void { this.createForm.update(f => ({ ...f, receivedBy: value })); }
  updateCreateFormNotes(value: string): void { this.createForm.update(f => ({ ...f, notes: value })); }
  updateCreateFormItemName(index: number, value: string): void {
    const cat = this.catalogItems().find(c => c.id === value || c.name === value);
    this.createForm.update(f => {
      const items = [...f.items];
      items[index] = {
        ...items[index],
        itemId: cat?.id || '',
        itemName: cat?.name || value,
        unit: cat?.unit || items[index].unit,
        unitPrice: cat?.unitPrice ?? items[index].unitPrice,
      };
      return { ...f, items };
    });
  }
  updateCreateFormItemQuantity(index: number, value: number): void {
    this.createForm.update(f => {
      const items = [...f.items];
      items[index] = { ...items[index], quantity: value };
      return { ...f, items };
    });
  }
  updateCreateFormItemReceived(index: number, value: number): void {
    this.createForm.update(f => {
      const items = [...f.items];
      items[index] = { ...items[index], received: value };
      return { ...f, items };
    });
  }
  updateCreateFormItemUnit(index: number, value: string): void {
    this.createForm.update(f => {
      const items = [...f.items];
      items[index] = { ...items[index], unit: value };
      return { ...f, items };
    });
  }

  addCreateFormItem(): void {
    this.createForm.update(f => ({ ...f, items: [...f.items, { itemName: '', quantity: 1, unit: 'pcs', received: 1 }] }));
  }

  removeCreateFormItem(index: number): void {
    this.createForm.update(f => ({ ...f, items: f.items.filter((_, i) => i !== index) }));
  }

  exportCsv(): void {
    const rows = this.filteredGRNs();
    const header = ['GRN#', 'Date', 'Supplier', 'PO#', 'Items', 'Status', 'Total Value'];
    const lines = [header.join(',')].concat(
      rows.map(r => [
        r.grnNumber,
        new Date(r.grnDate).toLocaleDateString('en-US'),
        `"${r.supplierName.replace(/"/g, '""')}"`,
        r.poNumber,
        String(r.items.length),
        r.status,
        r.totalValue.toFixed(2),
      ].join(',')),
    );
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'grn-export.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  autoDismissNotification(): void {
    setTimeout(() => this.notification.set(null), 4000);
  }

  dismissNotification(): void {
    this.notification.set(null);
  }

  formatDate(iso: string): string {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  getStatusBadgeClass(status: string): string {
    const map: Record<string, string> = {
      'Pending Inspection': 'pending-inspection',
      'Passed': 'passed',
      'Failed': 'failed',
      'Partially Received': 'partial',
    };
    return map[status] || '';
  }

  getTotalReceived(items: GrnItem[]): number {
    return items.reduce((s, i) => s + i.received, 0);
  }

  getTotalOrdered(items: GrnItem[]): number {
    return items.reduce((s, i) => s + i.quantity, 0);
  }
}
