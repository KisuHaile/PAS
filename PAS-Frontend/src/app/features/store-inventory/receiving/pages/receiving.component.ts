import { Component, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CurrentUserService } from '../../../../core/services/current-user.service';
import { SuppliersService } from '../../../../core/services/suppliers.service';
import { ReceivingNotesService } from '../../../../core/services/receiving-notes.service';
import {
  ReceivingNoteService,
  AssignableInspectorDto,
  GrnInspectorAssignmentDto,
} from '../../../receiving/receiving-notes/services/receiving-note.service';
import { ItemMasterService } from '../../../../core/services/item-master.service';
import { InspectionsService } from '../../../../core/services/inspections.service';
import { UsersService } from '../../../../core/services/users.service';
import { ToastService } from '../../../../core/services/toast.service';

import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, PieChart, LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([BarChart, PieChart, LineChart, TooltipComponent, GridComponent, LegendComponent, CanvasRenderer]);

interface GRNItem {
  itemId?: string;
  itemName: string;
  sku: string;
  ordered: number;
  delivered: number;
  accepted: number;
  rejected: number;
  uom: string;
  unitPrice?: number;
}

interface PendingGRN {
  id: string;
  grnNumber: string;
  supplier: string;
  poNumber: string;
  receivedDate: string;
  status: 'Pending Inspection' | 'Partially Inspected' | 'Awaiting Approval' | 'Completed';
  items: number;
  value: number;
  priority: string;
}

interface InspectionItem {
  itemName: string;
  sku: string;
  delivered: number;
  passed: number;
  failed: number;
  status: string;
}

interface InspectionRecord {
  id: string;
  grnNumber: string;
  supplier: string;
  receivedDate: string;
  inspector: string;
  status: 'Pending' | 'In Progress' | 'Completed' | 'Failed';
  items: InspectionItem[];
  priority: 'High' | 'Medium' | 'Low';
}

interface GRNHistory {
  id?: string;
  grnNumber: string;
  date: string;
  supplier: string;
  poNumber: string;
  items: number;
  value: number;
  status: string;
  inspectedBy: string;
}

interface TopSupplier {
  name: string;
  deliveries: number;
  value: number;
  percentage: number;
}

interface GRNSupplier {
  id: string;
  name: string;
}

@Component({
  selector: 'app-receiving',
  standalone: true,
  imports: [CommonModule, FormsModule, NgxEchartsDirective],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './receiving.component.html',
  styleUrls: ['./receiving.component.scss'],
})
export class ReceivingComponent {
  todayDate = new Date().toLocaleDateString();
  activeTab = signal<'summary' | 'grn' | 'inspection' | 'history'>('summary');

  private readonly currentUserService = inject(CurrentUserService);
  private readonly suppliersService = inject(SuppliersService);
  private readonly receivingNotesService = inject(ReceivingNotesService);
  private readonly receivingNoteApi = inject(ReceivingNoteService);
  private readonly itemMasterService = inject(ItemMasterService);
  private readonly inspectionsService = inject(InspectionsService);
  private readonly usersService = inject(UsersService);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);

  isLoading = signal(false);
  errorMessage = signal('');

  // ══════════════════════════════════════════════════════════════
  //  SUMMARY / OVERVIEW
  // ══════════════════════════════════════════════════════════════

  totalPendingGRNs = computed(() =>
    this.allHistory().filter(h => h.status.toLowerCase().includes('pending')).length
  );

  pendingInspections = computed(() => this.allInspections().length);

  receivedToday = computed(() => {
    const today = new Date().toLocaleDateString();
    return this.allHistory().filter(h => h.date === today).length;
  });

  totalItemsReceived = computed(() =>
    this.allHistory().reduce((sum, h) => sum + (h.items || 0), 0)
  );

  totalGRNsThisMonth = computed(() => this.allHistory().length);

  avgInspectionTime = signal('1.2d');

  

  receivingTrend = computed(() => {
    const history = this.allHistory();
    const now = new Date().getTime();
    const oneWeekMs = 7 * 24 * 60 * 60 * 1000;

    const weekCounts = [0, 0, 0, 0, 0, 0, 0, 0];

    for (const record of history) {
      if (!record.date || record.date === 'N/A') continue;
      const recordTime = new Date(record.date).getTime();
      if (isNaN(recordTime)) continue;

      const diffMs = now - recordTime;
      const weeksAgo = Math.floor(diffMs / oneWeekMs);

      if (weeksAgo >= 0 && weeksAgo < 8) {
        const bucketIndex = 7 - weeksAgo;
        weekCounts[bucketIndex]++;
      }
    }

    return [
      { week: 'W1', grns: weekCounts[0] },
      { week: 'W2', grns: weekCounts[1] },
      { week: 'W3', grns: weekCounts[2] },
      { week: 'W4', grns: weekCounts[3] },
      { week: 'W5', grns: weekCounts[4] },
      { week: 'W6', grns: weekCounts[5] },
      { week: 'W7', grns: weekCounts[6] },
      { week: 'W8', grns: weekCounts[7] }
    ];
  });
  supplierDistribution = computed(() => {
    const history = this.allHistory();
    if (history.length === 0) {
      return [{ value: 100, name: 'No data', itemStyle: { color: '#94a3b8' } }];
    }

    const counts = new Map<string, number>();
    for (const h of history) {
      const sup = h.supplier || 'Unknown';
      counts.set(sup, (counts.get(sup) || 0) + 1);
    }

    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'];
    let idx = 0;

    return Array.from(counts.entries()).map(([name, count]) => ({
      name,
      value: Math.round((count / history.length) * 100),
      itemStyle: { color: colors[idx++ % colors.length] }
    }));
  });

  get trendChartOpts(): Record<string, unknown> {
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: '5%', right: '5%', bottom: '8%', top: '10%', containLabel: true },
      xAxis: { type: 'category', data: this.receivingTrend().map(w => w.week), axisLabel: { color: '#94a3b8', fontWeight: 600 }, axisLine: { show: false }, axisTick: { show: false } },
      yAxis: { type: 'value', axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: 'rgba(148,163,184,0.12)' } } },
      series: [{
        type: 'bar', data: this.receivingTrend().map(w => ({
          value: w.grns,
          itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: '#3b82f6' }, { offset: 1, color: '#6366f1' }]) as any, borderRadius: [6, 6, 0, 0] }
        })),
        barWidth: '55%', animationDuration: 800, animationEasing: 'elasticOut'
      }]
    };
  }

  get supplierChartOpts(): Record<string, unknown> {
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      series: [{
        type: 'pie', radius: ['55%', '78%'], center: ['50%', '50%'],
        avoidLabelOverlap: false,
        label: { show: true, position: 'outside', formatter: '{b}\n{d}%', color: '#94a3b8', fontSize: 11, lineHeight: 16, fontWeight: 600 },
        emphasis: { itemStyle: { shadowBlur: 15, shadowOffsetX: 0, shadowColor: 'rgba(0,0,0,0.2)' } },
        animationDuration: 1000, animationEasing: 'cubicOut',
        data: this.supplierDistribution()
      }]
    };
  }

  // ══════════════════════════════════════════════════════════════
  //  CREATE GRN (Wizard)
  // ══════════════════════════════════════════════════════════════
  grnStep = signal(1);
  readonly totalGrnSteps = 4;

  suppliers = signal<GRNSupplier[]>([]);
  catalogItems = signal<any[]>([]);

  isLoadingSuppliers = signal(true);

  private loadSuppliers(): void {
    this.isLoadingSuppliers.set(true);
    this.suppliersService.getAll().subscribe({
      next: (res: any) => {
        this.isLoadingSuppliers.set(false);
        const payload = res?.data ?? res;
        const list: any[] = Array.isArray(payload)
          ? payload
          : (Array.isArray(payload?.items) ? payload.items : []);

        if (list.length > 0) {
          this.suppliers.set(list.map((s: any) => ({
            id: s.id,
            name: s.supplierName || s.name || 'Unnamed Supplier'
          })));
        } else {

          this.suppliers.set([]);
        }
      },
      error: (err) => {
        this.isLoadingSuppliers.set(false);
        console.error('Error fetching database suppliers:', err);
        this.suppliers.set([]);
      }
    });
  }

  private loadCatalogItems(): void {
    this.itemMasterService.getItemMasters(1, 100).subscribe({
      next: (res: any) => {
        const data = res?.data;
        const list: any[] = Array.isArray(data)
          ? data
          : (Array.isArray(data?.items) ? data.items : []);

        if (list.length > 0) {
          this.catalogItems.set(list);
          this.grnItems.set(list.slice(0, 4).map(it => ({
            itemId: it.id,
            itemName: it.itemName,
            sku: it.sku,
            ordered: 10,
            delivered: 10,
            accepted: 10,
            rejected: 0,
            unitPrice: Number(it.unitPrice ?? 100),
            uom: it.unitOfMeasure || 'PCS'
          })));
        }
      }
    });
  }

  searchSupplier = signal('');
  selectedSupplier = signal<GRNSupplier | null>(null);
  showSupplierDropdown = signal(false);
  poNumber = signal('');
  deliveryNote = signal('');
  receivedDate = signal(new Date().toISOString().split('T')[0]);
  grnNumber = signal('');
  grnItems = signal<GRNItem[]>([]);

  notes = signal('');
  generatePrint = signal(true);
  notifySupplier = signal(true);
  attachDocuments = signal(false);

  filteredSuppliers = computed(() => {
    const s = this.searchSupplier().trim().toLowerCase();
    const all = this.suppliers();
    if (!s) return all;
    return all.filter(sup => sup.name.toLowerCase().includes(s));
  });

  onSupplierDropdownSelect(supplierId: string): void {
    const match = this.suppliers().find(s => s.id === supplierId);
    if (match) {
      this.selectedSupplier.set(match);
      this.generateGrnNumber();
    } else {
      this.selectedSupplier.set(null);
    }
  }

  selectSupplier(sup: GRNSupplier): void {
    this.selectedSupplier.set(sup);
    this.generateGrnNumber();
  }

  clearSelectedSupplier(): void {
    this.selectedSupplier.set(null);
  }

  updateRejectedQty(index: number, rejected: number): void {
    this.grnItems.update(items => {
      const copy = [...items];
      const del = copy[index].delivered;
      const rej = Math.min(del, Math.max(0, Number(rejected) || 0));
      copy[index] = {
        ...copy[index],
        rejected: rej,
        accepted: Math.max(0, del - rej)
      };
      return copy;
    });
  }

  updateDeliveredQty(index: number, delivered: number): void {
    this.grnItems.update(items => {
      const copy = [...items];
      const del = Math.max(0, Number(delivered) || 0);
      copy[index] = {
        ...copy[index],
        delivered: del,
        accepted: Math.max(0, del - copy[index].rejected)
      };
      return copy;
    });
  }

  removeItem(index: number): void {
    this.grnItems.update(items => items.filter((_, i) => i !== index));
  }

  generateGrnNumber(): void {
    const currentYear = new Date().getFullYear();
    const history = this.allHistory();
    let maxSequence = 0;
    const regex = new RegExp(`GRN-${currentYear}-(\\d+)`, 'i');

    for (const h of history) {
      const match = h.grnNumber?.match(regex);
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (num > maxSequence) {
          maxSequence = num;
        }
      }
    }

    const nextSeq = maxSequence > 0 ? maxSequence + 1 : history.length + 1;
    this.grnNumber.set(`GRN-${currentYear}-${String(nextSeq).padStart(3, '0')}`);
  }

  grnNextStep(): void { this.grnStep.update(s => Math.min(s + 1, this.totalGrnSteps)); }
  grnPreviousStep(): void { this.grnStep.update(s => Math.max(s - 1, 1)); }

  submitGRN(): void {
    const supplier = this.selectedSupplier();
    if (!supplier) {
      this.toast.warning('Please select a registered supplier.');
      return;
    }

    if (this.grnItems().length === 0) {
      this.toast.warning('Please select at least one item to receive.');
      return;
    }

    this.isLoading.set(true);

    const command = {
      grnNumber: this.grnNumber(),
      supplierId: supplier.id,
      poNumber: this.poNumber() || `PO-${new Date().getFullYear()}-001`,
      deliveryNoteNumber: this.deliveryNote() || `DN-${Date.now().toString().slice(-4)}`,
      remarks: this.notes() || 'Received at main warehouse',
      items: this.grnItems().map(item => ({
        itemId: item.itemId,
        quantity: item.accepted > 0 ? item.accepted : item.delivered,
        unitPrice: item.unitPrice || 100
      }))
    };

    this.receivingNotesService.create(command as any).subscribe({
      next: () => {
        this.isLoading.set(false);
        this.resetGRNForm();
        this.loadHistory();
        this.activeTab.set('history');
        this.toast.success(`GRN ${command.grnNumber} created successfully!`);
      },
      error: (err: any) => {
        this.isLoading.set(false);
        this.toast.error('Failed to submit GRN: ' + (err?.error?.message || err?.message || 'Server error'));
      }
    });
  }

  cancelGRN(): void {
    this.resetGRNForm();
  }

  private resetGRNForm(): void {
    this.grnStep.set(1);
    this.selectedSupplier.set(null);
    this.poNumber.set('');
    this.deliveryNote.set('');
    this.notes.set('');
  }

  getGrnStepTitle(): string {
    switch (this.grnStep()) {
      case 1: return 'Shipment Information';
      case 2: return 'Items & Quantities';
      case 3: return 'Batch / Lot Details';
      case 4: return 'Review & Submit';
      default: return '';
    }
  }

  // ══════════════════════════════════════════════════════════════
  //  INSPECTION QUEUE
  // ══════════════════════════════════════════════════════════════
  inspectionSearch = signal('');
  inspectionFilter = signal('All');
  inspectionPriority = signal('All');

  readonly inspectionFilters = ['All', 'Pending', 'In Progress', 'Completed', 'Failed'];
  readonly priorities = ['All', 'High', 'Medium', 'Low'];

  private readonly allInspections = signal<InspectionRecord[]>([]);

  filteredInspections = computed(() => {
    const search = this.inspectionSearch().toLowerCase();
    const status = this.inspectionFilter();
    const priority = this.inspectionPriority();
    return this.allInspections().filter(insp => {
      const matchSearch = !search || insp.grnNumber.toLowerCase().includes(search) || insp.supplier.toLowerCase().includes(search);
      const matchStatus = status === 'All' || insp.status === status;
      const matchPriority = priority === 'All' || insp.priority === priority;
      return matchSearch && matchStatus && matchPriority;
    });
  });

  // Inspection Modal
  showInspectionModal = signal(false);
  selectedInspection = signal<InspectionRecord | null>(null);
  inspectionResult = signal<'Pass' | 'Fail' | 'Conditional Pass'>('Pass');
  inspectionNotes = signal('');
  inspectionItems = signal<InspectionItem[]>([]);

  // Assign Inspector Modal
  showAssignModal = signal(false);
  selectedAssignInspection = signal<InspectionRecord | null>(null);
  selectedInspectorName = signal('');
  availableInspectors = signal<string[]>([]);
  assignableInspectorsList = signal<AssignableInspectorDto[]>([]);

  constructor() {
    this.loadSuppliers();
    this.loadCatalogItems();
    this.loadInspections();
    this.loadHistory();
    this.loadInspectors();

    this.route.queryParams.subscribe((params) => {
      if (params['tab']) {
        this.activeTab.set(params['tab'] as any);
      }
      if (params['id']) {
        setTimeout(() => {
          const match = this.allInspections().find((i) => i.id === params['id']);
          if (match) {
            this.openInspectionModal(match);
          }
        }, 350);
      }
    });

  }

  private loadInspections(): void {
    forkJoin({
      notesRes: this.receivingNotesService.getAll({ pageSize: 50 }),
      assignRes: this.receivingNoteApi.getAssignments().pipe(catchError(() => of({ success: true, data: [] as GrnInspectorAssignmentDto[] }))),
    }).subscribe({
      next: ({ notesRes, assignRes }) => {
        const res: any = notesRes;
        const payload = res?.data ?? res;
        const list: any[] = Array.isArray(payload)
          ? payload
          : (Array.isArray(payload?.items) ? payload.items : []);

        const assignMap = new Map<string, GrnInspectorAssignmentDto>();
        for (const a of (assignRes?.data ?? [])) {
          if (a.receivingNoteId) {
            assignMap.set(String(a.receivingNoteId).toLowerCase(), a);
          }
        }

        const pendingNotes = list.filter((r: any) =>
          !r.hasInspection && (!r.status || r.status.toLowerCase().includes('pending') || r.status.toLowerCase().includes('review'))
        );

        this.allInspections.set(pendingNotes.map((r: any) => {
          const assign = assignMap.get(String(r.id).toLowerCase());
          const inspectorDisplay = assign
            ? `${assign.assigneeRole} - ${assign.assigneeName}`
            : (r.receivedBy || 'Unassigned');
          return {
            id: r.id,
            grnNumber: r.grnNumber || 'GRN-N/A',
            supplier: r.supplierName || 'Unknown Supplier',
            receivedDate: r.receivedDate ? new Date(r.receivedDate).toLocaleDateString() : 'N/A',
            inspector: inspectorDisplay,
            status: 'Pending',
            priority: 'High',
            items: [
              {
                itemName: 'Shipment Items',
                sku: `Items: ${r.itemCount || 1}`,
                delivered: r.totalQuantity || 1,
                passed: r.totalQuantity || 1,
                failed: 0,
                status: 'Pending'
              }
            ]
          };
        }));
      },
      error: (err: any) => {
        console.error('Failed to load pending inspections from database:', err);
      }
    });
  }

  openInspectionModal(inspection: InspectionRecord): void {
    this.selectedInspection.set(inspection);
    this.inspectionResult.set('Pass');
    this.inspectionNotes.set('');
    this.showInspectionModal.set(true);
    if (inspection.id) {
      this.receivingNotesService.getById(inspection.id).subscribe({
        next: (res: any) => {
          const detail = res?.data ?? res;
          const items = detail?.items || [];
          if (items.length > 0) {
            this.inspectionItems.set(items.map((it: any) => ({
              itemId: it.itemId,
              itemName: it.itemName || 'Item',
              sku: it.sku || 'N/A',
              delivered: it.receivedQuantity,
              passed: it.acceptedQuantity ?? it.receivedQuantity,
              failed: it.rejectedQuantity ?? 0,
              status: 'Passed'
            })));
          } else {
            this.inspectionItems.set(inspection.items.map(i => ({ ...i })));
          }
        },
        error: () => {
          this.inspectionItems.set(inspection.items.map(i => ({ ...i })));
        }
      });
    } else {
      this.inspectionItems.set(inspection.items.map(i => ({ ...i })));
    }
  }

  closeInspectionModal(): void {
    this.showInspectionModal.set(false);
    this.selectedInspection.set(null);
    this.inspectionItems.set([]);
  }

  submitInspection(): void {
    const selected = this.selectedInspection();
    if (!selected) return;

    this.isLoading.set(true);

    const command = {
      receivingNoteId: selected.id,
      deviationNotes: this.inspectionNotes() || 'Inspection completed successfully',
      items: (this.inspectionItems() || []).map((item: any) => {
        const delivered = Number(item.delivered || 1);
        const passed = Number(item.passed ?? delivered);
        const failed = Math.max(0, delivered - passed);

        return {
          itemId: item.itemId,
          receivedQuantity: delivered,
          acceptedQuantity: passed,
          rejectedQuantity: failed,
          remarks: this.inspectionResult()
        };
      })
    };

    this.inspectionsService.create(command as any).subscribe({
      next: () => {
        this.isLoading.set(false);
        this.closeInspectionModal();
        this.loadInspections();
        this.loadHistory();
        this.toast.success('Inspection submitted successfully!');
      },
      error: (err: any) => {
        this.isLoading.set(false);
        const msg = err?.error?.message || err?.error?.title || err?.message || 'Server error';
        this.toast.error('Failed to submit inspection: ' + msg);
      }
    });
  }

  private loadInspectors(): void {
    this.receivingNoteApi.getAssignableInspectors().subscribe({
      next: (res) => {
        const list = Array.isArray(res?.data) ? res.data : [];
        this.assignableInspectorsList.set(list);
        const names = list.map((u) => `${u.role} - ${u.fullName}`);
        this.availableInspectors.set(names);
        if (names.length > 0 && !this.selectedInspectorName()) {
          this.selectedInspectorName.set(names[0]);
        }
      },
      error: () => {
        this.assignableInspectorsList.set([]);
        this.availableInspectors.set([]);
      },
    });
  }

  assignInspector(inspection: InspectionRecord): void {
    this.selectedAssignInspection.set(inspection);
    this.selectedInspectorName.set(
      inspection.inspector !== 'Unassigned' ? inspection.inspector : (this.availableInspectors()[0] || '')
    );
    this.showAssignModal.set(true);
  }

  closeAssignModal(): void {
    this.showAssignModal.set(false);
    this.selectedAssignInspection.set(null);
  }

  confirmAssignInspector(): void {
    const insp = this.selectedAssignInspection();
    const inspector = this.selectedInspectorName();
    if (!insp || !inspector) return;

    const matched = this.assignableInspectorsList().find((u) => `${u.role} - ${u.fullName}` === inspector);
    if (matched) {
      this.receivingNoteApi.assignInspector(insp.id, {
        assigneeUserId: matched.userId,
        assigneeName: matched.fullName,
        assigneeRole: matched.role,
      }).subscribe({
        next: () => {
          this.allInspections.update(list => list.map(item =>
            item.id === insp.id ? { ...item, inspector } : item
          ));
          this.closeAssignModal();
          this.toast.success(`Assigned ${inspector} to ${insp.grnNumber}`);
        },
        error: () => {
          this.toast.error(`Failed to assign ${inspector} to ${insp.grnNumber}`);
        },
      });
      return;
    }

    this.allInspections.update(list => list.map(item =>
      item.id === insp.id ? { ...item, inspector } : item
    ));

    this.closeAssignModal();
    this.toast.success(`Assigned ${inspector} to ${insp.grnNumber}`);
  }

  // ══════════════════════════════════════════════════════════════
  //  RECEIVING HISTORY
  // ══════════════════════════════════════════════════════════════
  historySearch = signal('');
  historyDateStart = signal('');
  historyDateEnd = signal('');
  historyStatus = signal('All');

  private readonly allHistory = signal<GRNHistory[]>([]);

  filteredHistory = computed(() => {
    const search = this.historySearch().toLowerCase();
    const status = this.historyStatus();
    return this.allHistory().filter(h => {
      const matchSearch = !search || h.grnNumber.toLowerCase().includes(search) || h.supplier.toLowerCase().includes(search) || h.poNumber.toLowerCase().includes(search);
      const matchStatus = status === 'All' || h.status === status;
      return matchSearch && matchStatus;
    });
  });

  // History Modal
  showHistoryModal = signal(false);
  selectedHistory = signal<GRNHistory | null>(null);
  historyModalItems = signal<any[]>([]); 

  totalGRNs = computed(() => this.allHistory().length);
  totalItemsReceivedHistory = computed(() => this.allHistory().reduce((s, h) => s + h.items, 0));
  totalValueReceived = computed(() => this.allHistory().reduce((s, h) => s + h.value, 0));

  topSuppliers = computed<TopSupplier[]>(() => {
    const history = this.allHistory();
    if (!history || history.length === 0) {
      return [];
    }

    const supplierMap = new Map<string, { deliveries: number; value: number }>();

    for (const record of history) {
      const name = record.supplier || 'Unknown Supplier';
      const existing = supplierMap.get(name) || { deliveries: 0, value: 0 };
      existing.deliveries += 1;
      existing.value += record.value || 0;
      supplierMap.set(name, existing);
    }

    const totalDeliveries = history.length;

    return Array.from(supplierMap.entries())
      .map(([name, data]) => ({
        name,
        deliveries: data.deliveries,
        value: data.value,
        percentage: totalDeliveries > 0 ? Math.round((data.deliveries / totalDeliveries) * 100) : 0
      }))
      .sort((a, b) => b.deliveries - a.deliveries)
      .slice(0, 5);
  });

  private loadHistory(): void {
    this.receivingNotesService.getAll({ pageSize: 50 }).subscribe({
      next: (res: any) => {
        const payload = res?.data ?? res;
        const items: any[] = Array.isArray(payload)
          ? payload
          : (Array.isArray(payload?.items) ? payload.items : []);

        if (items.length > 0) {
          const mapped = items.map((r: any) => {
            const rawQty = Number(r.totalQuantity || r.itemCount || 0);
            const rawVal = Number(r.totalValue || 0);

            const record: GRNHistory = {
              id: r.id,
              grnNumber: r.grnNumber || 'GRN-N/A',
              date: r.receivedDate ? new Date(r.receivedDate).toLocaleDateString() : 'N/A',
              supplier: r.supplierName || 'Unknown Supplier',
              poNumber: r.poNumber || 'PO-2026-001',
              items: rawQty,
              value: rawVal > 0 ? rawVal : (rawQty > 0 ? rawQty * 100 : 0),
              status: r.hasInspection ? 'Approved' : (r.status === 'PendingInspection' ? 'Pending Inspection' : (r.status || 'Pending Inspection')),
              inspectedBy: r.receivedBy || 'Storekeeper'
            };

        
            if ((record.items === 0 || record.value === 0) && r.id) {
              this.receivingNotesService.getById(r.id).subscribe({
                next: (detailRes: any) => {
                  const detail = detailRes?.data ?? detailRes;
                  const detailItems = detail?.items || [];
                  if (detailItems.length > 0) {
                    const totalQty = detailItems.reduce((acc: number, item: any) => acc + (Number(item.receivedQuantity) || 0), 0);
                    const totalVal = detailItems.reduce((acc: number, item: any) => acc + ((Number(item.receivedQuantity) || 0) * (Number(item.unitPrice) || 100)), 0);

                    this.allHistory.update(list => list.map(h =>
                      h.grnNumber === record.grnNumber
                        ? { ...h, items: totalQty, value: totalVal > 0 ? totalVal : totalQty * 100 }
                        : h
                    ));
                  }
                }
              });
            }

            return record;
          });

          this.allHistory.set(mapped);
        } else {
          this.allHistory.set([]);
        }
      },
      error: (err: any) => {
        console.error('Failed to load receiving history:', err);
      }
    });
  }

  openHistoryModal(record: GRNHistory): void {
    this.selectedHistory.set(record);
    this.historyModalItems.set([]);
    this.showHistoryModal.set(true);

    if (record.id) {
      this.receivingNotesService.getById(record.id).subscribe({
        next: (res: any) => {
          const detail = res?.data ?? res;
          this.historyModalItems.set(detail?.items || []);
        },
        error: (err: any) => console.error('Failed to load note items', err)
      });
    }
  }

  closeHistoryModal(): void {
    this.showHistoryModal.set(false);
    this.selectedHistory.set(null);
    this.historyModalItems.set([]);
  }

  printGRN(record: GRNHistory): void {
    this.openHistoryModal(record);
    setTimeout(() => window.print(), 350);
  }

  emailGRN(record: GRNHistory): void {
    const subject = encodeURIComponent(`Goods Received Note - ${record.grnNumber}`);
    const body = encodeURIComponent(
      `Hello,\n\nPlease find the details for Goods Received Note ${record.grnNumber}:\n\n` +
      `GRN Number: ${record.grnNumber}\n` +
      `Supplier: ${record.supplier}\n` +
      `PO Number: ${record.poNumber}\n` +
      `Received Date: ${record.date}\n` +
      `Status: ${record.status}\n` +
      `Total Items: ${record.items}\n` +
      `Total Value: $${record.value}\n` +
      `Inspected By: ${record.inspectedBy}\n\n` +
      `Regards,\nPAS Store Inventory Team`
    );
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  }

  async downloadGRN(record: GRNHistory): Promise<void> {
    try {
      const { jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;
      let items: any[] = [];
      if (this.selectedHistory()?.id === record.id && this.historyModalItems().length > 0) {
        items = this.historyModalItems();
      } else if (record.id) {
        try {
          const res: any = await new Promise((resolve, reject) => {
            this.receivingNotesService.getById(record.id!).subscribe({ next: resolve, error: reject });
          });
          const detail = res?.data ?? res;
          items = detail?.items || [];
        } catch {
          items = [];
        }
      }

      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

      doc.setFontSize(18);
      doc.setTextColor(30, 41, 59);
      doc.setFont('helvetica', 'bold');
      doc.text('AFRICOM - Property & Asset Management', 14, 18);

      doc.setFontSize(13);
      doc.setTextColor(79, 70, 229);
      doc.text('GOODS RECEIVED NOTE (GRN)', 14, 26);

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.4);
      doc.line(14, 30, 196, 30);

      doc.setFontSize(9.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);

      doc.text('GRN Number:', 14, 38);
      doc.text('PO Number:', 14, 44);
      doc.text('Received Date:', 14, 50);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(record.grnNumber || 'N/A', 46, 38);
      doc.text(record.poNumber || 'N/A', 46, 44);
      doc.text(record.date || 'N/A', 46, 50);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text('Supplier:', 115, 38);
      doc.text('Status:', 115, 44);
      doc.text('Inspected By:', 115, 50);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(record.supplier || 'N/A', 145, 38);
      doc.text(record.status || 'N/A', 145, 44);
      doc.text(record.inspectedBy || 'Storekeeper', 145, 50);

      const headers = ['#', 'Item Description', 'SKU', 'Qty Received', 'UOM', 'Unit Price', 'Total'];
      let rows: string[][] = [];

      if (items.length > 0) {
        rows = items.map((item: any, idx: number) => {
          const qty = Number(item.receivedQuantity ?? item.quantity ?? 1);
          const price = Number(item.unitPrice ?? 100);
          return [
            String(idx + 1),
            String(item.itemName || 'Stock Item'),
            String(item.sku || '-'),
            String(qty),
            String(item.unitOfMeasure || 'PCS'),
            `$${price.toFixed(2)}`,
            `$${(qty * price).toFixed(2)}`
          ];
        });
      } else {
        rows = [[
          '1',
          'Received Inventory Goods',
          '-',
          String(record.items || 1),
          'LOT',
          `$${Number(record.value || 0).toFixed(2)}`,
          `$${Number(record.value || 0).toFixed(2)}`
        ]];
      }

      autoTable(doc, {
        startY: 56,
        head: [headers],
        body: rows,
        foot: [[
          '', '', '', '', '',
          'Total Value:',
          `$${Number(record.value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        ]],
        theme: 'striped',
        headStyles: {
          fillColor: [79, 70, 229],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 9
        },
        bodyStyles: {
          fontSize: 8.5,
          textColor: [30, 41, 59]
        },
        footStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 9
        },
        margin: { left: 14, right: 14 }
      });

      let finalY = (doc as any).lastAutoTable?.finalY ?? 160;
      if (finalY > 245) {
        doc.addPage();
        finalY = 25;
      } else {
        finalY += 20;
      }

      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);

      doc.text('Received By: ________________', 14, finalY);
      doc.text('Date: ____________', 70, finalY);

      doc.text('Inspected By: _______________', 110, finalY);
      doc.text('Date: ____________', 165, finalY);

      const filename = `${record.grnNumber || 'GRN'}.pdf`;
      doc.save(filename);
      this.toast.success(`GRN ${record.grnNumber} downloaded successfully!`);
    } catch (err) {
      console.error('Failed to download GRN PDF', err);
      this.toast.error('Failed to generate GRN PDF document.');
    }
  }

  // ══════════════════════════════════════════════════════════════
  //  UTILITIES
  // ══════════════════════════════════════════════════════════════
  formatValue(value: number): string {
    if (value >= 1000000) return '$' + (value / 1000000).toFixed(2) + 'M';
    if (value >= 1000) return '$' + (value / 1000).toFixed(0) + 'K';
    return '$' + value.toString();
  }

  getInspectionStatusColor(status: string): string {
    switch (status) {
      case 'Pending': return '#f59e0b';
      case 'In Progress': return '#3b82f6';
      case 'Completed': return '#10b981';
      case 'Failed': return '#ef4444';
      default: return '#94a3b8';
    }
  }

  getPriorityColor(priority: string): string {
    switch (priority) {
      case 'High': return '#ef4444';
      case 'Medium': return '#f59e0b';
      default: return '#10b981';
    }
  }
}
