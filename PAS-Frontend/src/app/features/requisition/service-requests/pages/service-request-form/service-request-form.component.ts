import { Component, DestroyRef, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ServiceRequestService, CreateServiceRequestRequest, CreateServiceRequestItemRequest } from '../../services/service-request.service';
import { ApiService } from '../../../../../core/services/api.service';
import { SignalRService } from '../../../../../core/services/signalr.service';
import { SuppliersService, SupplierCategoryMappingDto } from '../../../../../core/services/suppliers.service';
import { CategoriesService } from '../../../../../core/services/categories.service';
import { PropertyCategoriesService } from '../../../../../core/services/property-categories.service';
import { ItemMasterService, ItemClassificationDto } from '../../../../../core/services/item-master.service';
import { InventoryService } from '../../../../../core/services/inventory.service';
import { CurrentUserService } from '../../../../../core/services/current-user.service';
import {
  ProcurementRequisitionService,
  ProcurementRequisitionRecord,
  ProcurementRequisitionItem,
} from '../../../../../core/services/procurement-requisition.service';
import { normalizePasListResponse } from '../../../../../core/utils/pas-api-json.util';

interface ServiceRequestItem {
  id: string;
  srDetailId?: string;
  itemId: string;
  itemName: string;
  sku: string;
  unitOfMeasure: string;
  requestedQty: number;
  availableStock: number;
  minStock?: number;
  shelfId?: string;
  shelfLocation?: string;
}

interface DraftData {
  formData: Record<string, unknown>;
  selectedItems: ServiceRequestItem[];
  currentStep: number;
}

@Component({
  selector: 'app-service-request-form',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterLink],
  templateUrl: './service-request-form.component.html',
  styleUrls: ['./service-request-form.component.scss']
})
export class ServiceRequestFormComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly serviceRequestService = inject(ServiceRequestService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly apiService = inject(ApiService);
  private readonly signalRService = inject(SignalRService);
  private readonly suppliersService = inject(SuppliersService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly propertyCategoriesService = inject(PropertyCategoriesService);
  private readonly itemMasterService = inject(ItemMasterService);
  private readonly inventoryService = inject(InventoryService);
  private readonly currentUserService = inject(CurrentUserService);
  private readonly procurementService = inject(ProcurementRequisitionService);
  private readonly destroyRef = inject(DestroyRef);

  editingRequestId = signal<string | null>(null);
  isEditMode = computed(() => !!this.editingRequestId());
  isAdminProcurement = signal(this.router.url.startsWith('/admin'));
  backRoute = computed(() => (this.isAdminProcurement() ? '/admin/requisitions' : '/storekeeper/requests'));

  currentStep = signal(1);
  totalSteps = 3;
  loading = signal(false);
  emailSending = signal(false);
  error = signal<string | null>(null);

  requestForm!: FormGroup;

  availableItems = signal<any[]>([]);
  availableItemsCount = signal(0);
  selectedItems = signal<ServiceRequestItem[]>([]);
  lowStockOnly = signal(true);
  filterBySupplierCategory = signal(true);

  allCategories = signal<{ id: string; name: string; parentCategoryId: string | null; parentCategoryName: string }[]>([]);
  suppliersList = signal<{
    id: string;
    name: string;
    email: string;
    contactPerson: string;
    propertyTypeId: string;
    propertyTypeName: string;
    supplyCategoryId: string;
    supplyCategoryName: string;
    derivedCategories: string[];
  }[]>([]);
  selectedSupplierId = signal('');
  emailSubject = signal('');
  emailBody = signal('');
  savedProcurement = signal<ProcurementRequisitionRecord | null>(null);
  emailStatusMessage = signal<string | null>(null);
  mailtoFallbackUrl = signal<string | null>(null);

  notification = signal<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  showClearConfirm = signal(false);
  showCancelConfirm = signal(false);
  showSuccessModal = signal(false);

  itemSearch = signal('');

  departments = [
    'Information Technology (IT)',
    'Human Resources (HR)',
    'Finance',
    'Operations',
    'Warehouse',
    'Sales',
    'Marketing',
    'Procurement',
  ];

  urgencyLevels = [
    { value: 'low', label: 'Low' },
    { value: 'normal', label: 'Normal' },
    { value: 'high', label: 'High' },
    { value: 'urgent', label: 'Urgent' },
    { value: 'critical', label: 'Critical' },
  ];

  selectedSupplier = computed(() => {
    const id = this.selectedSupplierId();
    const name = String(this.requestForm?.get('companyName')?.value || '').trim().toLowerCase();
    return (
      this.suppliersList().find((s) => (id && s.id === id) || (name && s.name.toLowerCase() === name)) || null
    );
  });

  supplierSupplyCategoryIds = computed(() => {
    const sup = this.selectedSupplier();
    if (!sup) return new Set<string>();
    const ids = new Set<string>();
    const cats = this.allCategories();

    const addDescendants = (parentId: string) => {
      if (!parentId || ids.has(parentId)) return;
      ids.add(parentId);
      for (const child of cats) {
        if (child.parentCategoryId && child.parentCategoryId.toLowerCase() === parentId.toLowerCase()) {
          addDescendants(child.id);
        }
      }
    };

    if (sup.supplyCategoryId) {
      addDescendants(sup.supplyCategoryId);
    }
    if (sup.supplyCategoryName) {
      const matched = cats.find((c) => c.name.toLowerCase() === sup.supplyCategoryName.toLowerCase());
      if (matched) addDescendants(matched.id);
    }
    for (const dName of sup.derivedCategories || []) {
      const matched = cats.find((c) => c.name.toLowerCase() === dName.toLowerCase());
      if (matched) addDescendants(matched.id);
    }
    return ids;
  });

  supplierSupplyCategoryNames = computed(() => {
    const sup = this.selectedSupplier();
    if (!sup) return new Set<string>();
    const names = new Set<string>();
    const idSet = this.supplierSupplyCategoryIds();
    for (const c of this.allCategories()) {
      if (idSet.has(c.id)) names.add(c.name.toLowerCase());
    }
    if (sup.supplyCategoryName) names.add(sup.supplyCategoryName.toLowerCase());
    for (const dName of sup.derivedCategories || []) {
      if (dName) names.add(dName.toLowerCase());
    }
    return names;
  });

  hasSupplierSupplyCategory = computed(() =>
    this.supplierSupplyCategoryIds().size > 0 || this.supplierSupplyCategoryNames().size > 0
  );

  hasSupplierClassification = computed(() =>
    Boolean(this.selectedSupplier()?.propertyTypeId || this.selectedSupplier()?.propertyTypeName || this.hasSupplierSupplyCategory())
  );

  activeSupplyTypeLabel = computed(() => this.selectedSupplier()?.propertyTypeName || '');

  activeSupplyCategoryLabel = computed(() => {
    const sup = this.selectedSupplier();
    if (!sup) return '';
    if (sup.supplyCategoryName) return sup.supplyCategoryName;
    if (sup.derivedCategories?.length) return sup.derivedCategories.join(', ');
    return '';
  });

  activeSupplierClassificationLabel = computed(() =>
    [this.activeSupplyTypeLabel(), this.activeSupplyCategoryLabel()].filter(Boolean).join(' / ')
  );

  private getParentCategoryMatches(supCatId: string, supCatName: string): { id: string; name: string }[] {
    const cats = this.allCategories();
    const parents: { id: string; name: string }[] = [];
    for (const c of cats) {
      const idMatch = supCatId && c.id.toLowerCase() === supCatId.toLowerCase();
      const nameMatch = supCatName && c.name.toLowerCase() === supCatName.toLowerCase();
      if ((idMatch || nameMatch) && (c.parentCategoryId || c.parentCategoryName)) {
        const pid = (c.parentCategoryId || '').toLowerCase();
        const pname = (c.parentCategoryName || '').toLowerCase();
        const parentObj = cats.find(
          (p) => (pid && p.id.toLowerCase() === pid) || (pname && p.name.toLowerCase() === pname),
        );
        if (parentObj) {
          parents.push({ id: parentObj.id, name: parentObj.name });
        } else if (c.parentCategoryName) {
          parents.push({ id: c.parentCategoryId || '', name: c.parentCategoryName });
        }
      }
    }
    return parents;
  }

  private itemMatchesDirectCategory(item: any, catIds: Set<string>, catNames: Set<string>): boolean {
    const itemPropCatId = String(item.propertyCategoryId || '').toLowerCase();
    const itemPropCatName = String(item.propertyCategoryName || '').toLowerCase();
    const itemCatId = String(item.categoryId || '').toLowerCase();
    const itemCatName = String(item.categoryName || '').toLowerCase();
    const idList = Array.from(catIds).map((id) => id.toLowerCase());
    const idHit =
      (itemPropCatId && idList.includes(itemPropCatId)) ||
      (itemCatId && idList.includes(itemCatId));
    const nameHit =
      (itemPropCatName && catNames.has(itemPropCatName)) ||
      (itemCatName && catNames.has(itemCatName));
    return Boolean(idHit || nameHit);
  }

  private itemMatchesSupplier(item: any): boolean {
    const sup = this.selectedSupplier();
    if (!sup || !this.hasSupplierClassification()) {
      return true;
    }
    const supTypeId = (sup.propertyTypeId || '').toLowerCase();
    const supTypeName = (sup.propertyTypeName || '').toLowerCase();
    const hasCatFilter = this.hasSupplierSupplyCategory();
    const catIds = this.supplierSupplyCategoryIds();
    const catNames = this.supplierSupplyCategoryNames();

    const itemTypeId = String(item.propertyTypeId || '').toLowerCase();
    const itemTypeName = String(item.propertyTypeName || '').toLowerCase();
    const itemHasType = Boolean(itemTypeId || itemTypeName);

    if ((supTypeId || supTypeName) && itemHasType) {
      const typeHit =
        (supTypeId && itemTypeId && itemTypeId === supTypeId) ||
        (supTypeName && itemTypeName && itemTypeName === supTypeName);
      if (!typeHit) {
        return false;
      }
    }

    if (hasCatFilter) {
      if (this.itemMatchesDirectCategory(item, catIds, catNames)) {
        return true;
      }

      // If supplier's selected category is a subcategory (e.g. "cable" under "Electronics"),
      // check items in the parent category matching the subcategory keyword (e.g. "Cat6 Ethernet Cable")
      // or fall back to the parent category's low-stock items when none match directly.
      const parents = this.getParentCategoryMatches(sup.supplyCategoryId, sup.supplyCategoryName);
      if (parents.length > 0) {
        const parentIds = new Set(parents.map((p) => p.id.toLowerCase()).filter(Boolean));
        const parentNames = new Set(parents.map((p) => p.name.toLowerCase()).filter(Boolean));
        if (this.itemMatchesDirectCategory(item, parentIds, parentNames)) {
          const allItems = this.availableItems();
          const hasAnyDirectHit = allItems.some((it) => it.isLowStock && this.itemMatchesDirectCategory(it, catIds, catNames));
          if (!hasAnyDirectHit) {
            const subTokens = Array.from(catNames).filter((t) => t.length >= 2);
            const hasKeywordHitInParent = allItems.some((it) => {
              if (!it.isLowStock || !this.itemMatchesDirectCategory(it, parentIds, parentNames)) return false;
              const hay = `${it.itemName || ''} ${it.sku || ''} ${it.description || ''}`.toLowerCase();
              return subTokens.some((tok) => hay.includes(tok));
            });
            if (hasKeywordHitInParent) {
              const itemHay = `${item.itemName || ''} ${item.sku || ''} ${item.description || ''}`.toLowerCase();
              return subTokens.some((tok) => itemHay.includes(tok));
            }
            return true;
          }
        }
      }
      return false;
    }

    // Supplier only specified a Property Type (no specific Category):
    if (itemHasType) {
      return true;
    }
    if (supTypeName) {
      const itemCatName = String(item.categoryName || '').toLowerCase();
      const itemPropCatName = String(item.propertyCategoryName || '').toLowerCase();
      const itemHay = `${item.itemName || ''} ${item.description || ''} ${itemCatName}`.toLowerCase();
      return itemCatName === supTypeName || itemPropCatName === supTypeName || itemHay.includes(supTypeName);
    }
    return true;
  }

  matchingLowStockCount = computed(() =>
    this.availableItems().filter((item: any) => item.isLowStock && this.itemMatchesSupplier(item)).length
  );

  filteredItems = computed(() => {
    const q = this.itemSearch().toLowerCase();
    const onlyLow = this.isAdminProcurement() && this.lowStockOnly();
    const applySupFilter =
      this.isAdminProcurement() &&
      this.filterBySupplierCategory() &&
      this.hasSupplierClassification();

    return this.availableItems().filter((item: any) => {
      if (onlyLow && !item.isLowStock) {
        return false;
      }
      if (applySupFilter && !this.itemMatchesSupplier(item)) {
        return false;
      }
      if (!q) return true;
      return (
        item.itemName.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        (item.propertyTypeName || '').toLowerCase().includes(q) ||
        (item.propertyCategoryName || '').toLowerCase().includes(q) ||
        (item.categoryName || '').toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q)
      );
    });
  });

  lowStockCount = computed(() => this.availableItems().filter((i: any) => i.isLowStock).length);

  totalQuantity = computed(() =>
    this.selectedItems().reduce((sum, item) => sum + item.requestedQty, 0)
  );

  totalItemsCount = computed(() => this.selectedItems().length);

  draftExists = computed(() => localStorage.getItem(this.getDraftKey()) !== null);

  private getDraftKey(): string {
    return this.isAdminProcurement() ? 'adminProcurementRequisitionDraft' : 'serviceRequestDraft';
  }

  getUrgencyClass(urgency: string): string {
    const map: Record<string, string> = {
      low: 'urgency-low', normal: 'urgency-normal', high: 'urgency-high',
      urgent: 'urgency-urgent', critical: 'urgency-critical',
    };
    return map[urgency] || 'urgency-normal';
  }

  getUrgencyLabel(urgency: string): string {
    const level = this.urgencyLevels.find(u => u.value === urgency);
    return level?.label || urgency;
  }

  ngOnInit(): void {
    this.isAdminProcurement.set(this.router.url.startsWith('/admin'));
    this.initializeForms();
    this.loadAvailableItems();
    if (this.isAdminProcurement()) {
      this.loadSuppliers();
    }
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const id = params.get('id');
        this.editingRequestId.set(id);
        if (id) {
          this.loadExistingRequest(id);
        } else {
          this.loadDraft();
        }
      });
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (['ItemMaster', 'InventoryStock', 'ReceivingNote'].includes(evt.entityType)) {
          this.loadAvailableItems();
        }
        if (evt.entityType === 'Supplier' && this.isAdminProcurement()) {
          this.loadSuppliers();
        }
      });
  }

  private initializeForms(): void {
    if (this.isAdminProcurement()) {
      this.requestForm = this.fb.group({
        supplierId: [''],
        companyName: ['', Validators.required],
        companyEmail: [''],
        contactPerson: [''],
        urgency: ['normal', Validators.required],
        notes: [''],
      });
    } else {
      this.requestForm = this.fb.group({
        department: ['', Validators.required],
        purpose: ['', Validators.required],
        urgency: ['normal', Validators.required],
        notes: [''],
      });
    }
  }

  private loadSuppliers(): void {
    forkJoin({
      supRes: this.suppliersService.getAll().pipe(catchError(() => of({ data: [] as any[] }))),
      catRes: this.suppliersService.getSupplyCategories().pipe(catchError(() => of({ data: [] as SupplierCategoryMappingDto[] }))),
      propCats: this.propertyCategoriesService.getAll().pipe(catchError(() => of({ data: [] as any[] }))),
      allCats: this.categoriesService.getAllIncludingSubcategories().pipe(catchError(() => of({ data: [] as any[] }))),
    }).subscribe({
      next: ({ supRes, catRes, propCats, allCats }: any) => {
        const propCatsRaw = Array.isArray(propCats?.data) ? propCats.data : (propCats?.data?.items ?? []);
        const catsRaw = Array.isArray(allCats?.data) ? allCats.data : (allCats?.data?.items ?? []);
        const mergedCats = new Map<string, { id: string; name: string; parentCategoryId: string | null; parentCategoryName: string }>();
        for (const pc of propCatsRaw || []) {
          const id = String(pc.id);
          mergedCats.set(id.toLowerCase(), {
            id,
            name: String(pc.name || ''),
            parentCategoryId: null,
            parentCategoryName: '',
          });
        }
        for (const c of catsRaw || []) {
          const id = String(c.id);
          if (!mergedCats.has(id.toLowerCase())) {
            mergedCats.set(id.toLowerCase(), {
              id,
              name: String(c.name || c.categoryName || ''),
              parentCategoryId: c.parentCategoryId ? String(c.parentCategoryId) : null,
              parentCategoryName: String(c.parentCategoryName || ''),
            });
          }
        }
        this.allCategories.set(Array.from(mergedCats.values()));

        const supRaw = Array.isArray(supRes?.data) ? supRes.data : (supRes?.data?.items ?? []);
        const mapBySup = new Map<string, SupplierCategoryMappingDto>();
        for (const m of (catRes?.data ?? [])) {
          if (m.supplierId) mapBySup.set(String(m.supplierId).toLowerCase(), m);
        }

        const suppliers = (supRaw || [])
          .filter((s: any) => s.isActive !== false)
          .map((s: any) => {
            const id = String(s.id);
            const mapping = mapBySup.get(id.toLowerCase());
            const catId = mapping?.propertyCategoryId || mapping?.categoryId;
            const catName = mapping?.propertyCategoryName || mapping?.categoryName || (mapping?.derivedCategories?.[0] ?? '');
            return {
              id,
              name: String(s.supplierName || s.name || '').trim(),
              email: String(s.email || '').trim(),
              contactPerson: String(s.contactPerson || '').trim(),
              propertyTypeId: mapping?.propertyTypeId ? String(mapping.propertyTypeId) : '',
              propertyTypeName: mapping?.propertyTypeName || '',
              supplyCategoryId: catId ? String(catId) : '',
              supplyCategoryName: catName,
              derivedCategories: mapping?.derivedCategories ?? [],
            };
          })
          .filter((s: any) => !!s.name);

        this.suppliersList.set(suppliers);
        const curName = String(this.requestForm.get('companyName')?.value || '').trim();
        if (curName) {
          const matched = suppliers.find((s: any) => s.name === curName || s.id === this.requestForm.get('supplierId')?.value);
          if (matched) {
            this.selectedSupplierId.set(matched.id);
          }
        }
      },
      error: () => {},
    });
  }

  onSupplierSelectById(supplierId: string): void {
    this.selectedSupplierId.set(supplierId);
    const match = this.suppliersList().find((s) => s.id === supplierId);
    if (match) {
      this.requestForm.patchValue({
        supplierId: match.id,
        companyName: match.name,
        companyEmail: match.email || '',
        contactPerson: match.contactPerson || '',
      });
      this.filterBySupplierCategory.set(true);
    } else {
      this.requestForm.patchValue({
        supplierId: '',
        companyName: '',
        companyEmail: '',
        contactPerson: '',
      });
    }
  }

  onSupplierSelect(supplierName: string): void {
    const match = this.suppliersList().find((s) => s.name === supplierName);
    if (match) {
      this.onSupplierSelectById(match.id);
    }
  }

  private isGuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value?.trim() ?? '');
  }

  private loadAvailableItems(): void {
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      itemsRaw: this.apiService.get<unknown>('ItemMasters', { pageNumber: 1, pageSize: 500 }).pipe(catchError(() => of(null))),
      stockRes: this.inventoryService.getStockOverview({ pageNumber: 1, pageSize: 500 }).pipe(catchError(() => of({ success: false, data: [] as any[] }))),
      classRes: this.itemMasterService.getClassifications().pipe(catchError(() => of({ success: true, data: [] as ItemClassificationDto[] }))),
    }).subscribe({
      next: ({ itemsRaw, stockRes, classRes }) => {
        if (!itemsRaw) {
          this.availableItems.set([]);
          this.availableItemsCount.set(0);
          this.error.set('Could not load catalog items from server.');
          this.loading.set(false);
          return;
        }
        const classMap = new Map<string, ItemClassificationDto>();
        for (const cls of (classRes as any)?.data ?? []) {
          if (cls.itemId) classMap.set(String(cls.itemId).toLowerCase(), cls);
        }
        const stockByItemId = new Map<string, { total: number; min: number }>();
        const stockRows = Array.isArray((stockRes as any)?.data) ? (stockRes as any).data : [];
        for (const s of stockRows) {
          const itemId = String(s.itemId ?? '').trim();
          if (!itemId) continue;
          const qty = Number(s.currentQuantity ?? s.currentStock ?? s.availableQuantity ?? s.availableStock ?? 0);
          const min = Number(s.minStockLevel ?? s.minimumThreshold ?? 0);
          const prev = stockByItemId.get(itemId) || { total: 0, min: 0 };
          stockByItemId.set(itemId, { total: prev.total + qty, min: Math.max(prev.min, min) });
        }

        const normalized = normalizePasListResponse<Record<string, unknown>>(itemsRaw);
        const rows = (normalized.data ?? [])
          .map((r) => {
            const id = String(r['id'] ?? '').trim();
            const inv = stockByItemId.get(id);
            const cls = classMap.get(id.toLowerCase());
            const stockQuantity = inv ? inv.total : Number(r['stockQuantity'] ?? r['stockOnHand'] ?? r['quantityOnHand'] ?? 0);
            const rawMin = Number(r['reorderLevel'] ?? r['minStockLevel'] ?? inv?.min ?? 0);
            const minStock = rawMin > 0 ? rawMin : 10;
            return {
              id,
              itemName: String(r['itemName'] ?? r['name'] ?? r['description'] ?? '').trim() || 'Item',
              sku: String(r['sku'] ?? '').trim(),
              description: r['description'] != null ? String(r['description']) : '',
              unitOfMeasure: String(r['unitOfMeasure'] ?? r['unit'] ?? r['uom'] ?? 'ea').trim(),
              stockQuantity,
              minStock,
              isLowStock: stockQuantity <= minStock,
              propertyTypeId: cls?.propertyTypeId ? String(cls.propertyTypeId) : '',
              propertyTypeName: cls?.propertyTypeName || '',
              propertyCategoryId: cls?.propertyCategoryId ? String(cls.propertyCategoryId) : '',
              propertyCategoryName: cls?.propertyCategoryName || '',
              categoryId: r['categoryId'] != null ? String(r['categoryId']) : '',
              categoryName: r['categoryName'] != null ? String(r['categoryName']) : '',
            };
          })
          .filter((row) => this.isGuid(row.id))
          .sort((a, b) => Number(b.isLowStock) - Number(a.isLowStock) || a.stockQuantity - b.stockQuantity);

        this.availableItems.set(rows);
        this.availableItemsCount.set(rows.length);
        if (this.selectedItems().length > 0) {
          this.selectedItems.update((sel) =>
            sel.map((s) => {
              const found = rows.find((r) => r.id === s.itemId);
              return found
                ? { ...s, availableStock: found.stockQuantity, minStock: s.minStock ?? found.minStock }
                : s;
            }),
          );
        }
        this.loading.set(false);
      },
      error: () => {
        this.availableItems.set([]);
        this.availableItemsCount.set(0);
        this.error.set('Could not load catalog items from server.');
        this.loading.set(false);
      },
    });
  }

  refreshFormalLetter(): void {
    if (!this.isAdminProcurement()) return;
    const companyName = String(this.requestForm.get('companyName')?.value || '').trim();
    const contactPerson = String(this.requestForm.get('contactPerson')?.value || '').trim();
    const notes = String(this.requestForm.get('notes')?.value || '').trim();
    const currentUser = this.currentUserService.getCurrentUserValue();
    const senderName = currentUser?.fullName || currentUser?.username || 'System Administrator';
    const items: ProcurementRequisitionItem[] = this.selectedItems().map((it) => ({
      itemId: it.itemId,
      itemName: it.itemName,
      sku: it.sku,
      unitOfMeasure: it.unitOfMeasure,
      currentStock: it.availableStock,
      minStock: it.minStock ?? 10,
      requestedQty: it.requestedQty,
    }));
    const refNo = this.savedProcurement()?.requisitionNumber || 'PENDING-REF';
    this.emailSubject.set(this.procurementService.buildFormalLetterSubject(refNo, companyName));
    this.emailBody.set(
      this.procurementService.buildFormalLetterBody({
        requisitionNumber: refNo,
        companyName,
        contactPerson,
        notes,
        senderName,
        items,
      }),
    );
  }

  nextStep(): void {
    if (this.currentStep() < this.totalSteps) {
      if (this.validateCurrentStep()) {
        this.currentStep.update(s => s + 1);
        if (this.currentStep() === 3 && this.isAdminProcurement()) {
          this.refreshFormalLetter();
        }
        this.saveDraftData();
      }
    }
  }

  previousStep(): void {
    if (this.currentStep() > 1) {
      this.currentStep.update(s => s - 1);
    }
  }

  goToStep(step: number): void {
    if (step < this.currentStep()) {
      this.currentStep.set(step);
      return;
    }
    for (let s = this.currentStep(); s < step; s++) {
      if (!this.validateStep(s)) return;
    }
    this.currentStep.set(step);
    if (step === 3 && this.isAdminProcurement()) {
      this.refreshFormalLetter();
    }
    this.saveDraftData();
  }

  private validateStep(step: number): boolean {
    switch (step) {
      case 1:
        if (!this.requestForm.valid) {
          this.showNotification(
            'error',
            this.isAdminProcurement()
              ? 'Please enter the Company Name'
              : 'Please fill in all required fields (Department, Purpose)',
          );
          this.requestForm.markAllAsTouched();
          return false;
        }
        return true;
      case 2:
        if (this.selectedItems().length === 0) {
          this.showNotification('error', 'Please add at least one item to the requisition');
          return false;
        }
        return true;
      default:
        return true;
    }
  }

  private validateCurrentStep(): boolean {
    return this.validateStep(this.currentStep());
  }

  addItem(item: any): void {
    const existing = this.selectedItems().find(si => si.itemId === item.id);
    if (existing) {
      this.showNotification('info', 'Item already added to the request');
      return;
    }
    const defaultQty = this.isAdminProcurement()
      ? Math.max(1, (item.minStock ?? 10) - Number(item.stockQuantity ?? 0) || 10)
      : 1;
    const newItem: ServiceRequestItem = {
      id: 'temp_' + Math.random().toString(36).substr(2, 9),
      itemId: item.id,
      itemName: item.itemName,
      sku: item.sku,
      unitOfMeasure: item.unitOfMeasure,
      requestedQty: defaultQty,
      availableStock: item.stockQuantity,
      minStock: item.minStock,
    };
    this.selectedItems.update(items => [...items, newItem]);
    this.showNotification('success', `${item.itemName} added to request`);
  }

  removeItem(itemId: string): void {
    this.selectedItems.update(items => items.filter(item => item.id !== itemId));
  }

  updateItemQuantity(itemId: string, quantity: number): void {
    const q = Math.max(1, Math.floor(quantity));
    this.selectedItems.update(items =>
      items.map(item =>
        item.id === itemId ? { ...item, requestedQty: q } : item
      )
    );
  }

  onItemSearch(e: Event): void {
    this.itemSearch.set((e.target as HTMLInputElement).value);
  }

  saveDraft(): void {
    const draft: DraftData = {
      formData: this.requestForm.value,
      selectedItems: this.selectedItems(),
      currentStep: this.currentStep(),
    };
    localStorage.setItem(this.getDraftKey(), JSON.stringify(draft));
    this.showNotification('success', 'Draft saved successfully!');
  }

  private loadExistingRequest(id: string): void {
    this.loading.set(true);
    if (this.isAdminProcurement()) {
      this.procurementService.getById(id).subscribe({
        next: (res) => {
          this.loading.set(false);
          const pr = res?.data;
          if (!pr) return;
          this.savedProcurement.set(pr);
          const matchedSup = this.suppliersList().find(
            (s) => s.name.toLowerCase() === (pr.companyName || '').toLowerCase(),
          );
          if (matchedSup) {
            this.selectedSupplierId.set(matchedSup.id);
          }
          this.requestForm.patchValue({
            supplierId: matchedSup?.id || '',
            companyName: pr.companyName || '',
            companyEmail: pr.companyEmail || '',
            contactPerson: pr.contactPerson || '',
            urgency: (pr.urgency || 'normal').toLowerCase(),
            notes: pr.notes || '',
          });
          this.emailSubject.set(pr.emailSubject || '');
          this.emailBody.set(pr.emailBody || '');
          const items = (pr.items || []).map((it) => {
            const avail = this.availableItems().find((a) => a.id === String(it.itemId));
            return {
              id: String(it.itemId),
              itemId: String(it.itemId),
              itemName: it.itemName || avail?.itemName || '',
              sku: it.sku || avail?.sku || '',
              unitOfMeasure: it.unitOfMeasure || avail?.unitOfMeasure || 'PCS',
              requestedQty: Number(it.requestedQty || 1),
              availableStock: avail ? avail.stockQuantity : Number(it.currentStock ?? 0),
              minStock: Number(it.minStock ?? avail?.minStock ?? 10),
            } satisfies ServiceRequestItem;
          });
          this.selectedItems.set(items);
        },
        error: () => {
          this.loading.set(false);
          this.showNotification('error', 'Could not load existing requisition.');
        },
      });
      return;
    }

    this.serviceRequestService.getById(id).subscribe({
      next: (res) => {
        this.loading.set(false);
        const sr: any = res?.data;
        if (!sr) return;
        const urgencyVal = String(sr.urgency || sr.priority || 'normal').toLowerCase();
        this.requestForm.patchValue({
          department: sr.department || '',
          purpose: sr.purpose || '',
          urgency: urgencyVal || 'normal',
          notes: sr.notes || sr.remarks || '',
        });
        const items: ServiceRequestItem[] = (sr.items || []).map((it: any) => {
          const itemId = String(it.itemId || '');
          const avail = this.availableItems().find((a) => a.id === itemId);
          return {
            id: String(it.id || it.srDetailId || itemId),
            srDetailId: it.id ? String(it.id) : (it.srDetailId ? String(it.srDetailId) : undefined),
            itemId,
            itemName: it.itemName || avail?.itemName || '',
            sku: it.itemCode || it.sku || avail?.sku || '',
            unitOfMeasure: it.unitOfMeasure || avail?.unitOfMeasure || 'PCS',
            requestedQty: Number(it.requestedQty || 1),
            availableStock: avail ? avail.stockQuantity : Number(it.availableStock ?? 0),
            minStock: avail?.minStock,
            shelfId: it.shelfId ? String(it.shelfId) : undefined,
            shelfLocation: it.shelfLocation || undefined,
          };
        });
        this.selectedItems.set(items);
      },
      error: () => {
        this.loading.set(false);
        this.showNotification('error', 'Could not load service request for editing.');
      },
    });
  }

  loadDraft(): void {
    const raw = localStorage.getItem(this.getDraftKey());
    if (!raw) {
      return;
    }
    try {
      const draft: DraftData = JSON.parse(raw);
      this.requestForm.patchValue(draft.formData);
      this.selectedItems.set(draft.selectedItems || []);
      this.currentStep.set(draft.currentStep || 1);
      if (this.currentStep() === 3 && this.isAdminProcurement()) {
        this.refreshFormalLetter();
      }
    } catch {
      this.showNotification('error', 'Failed to load draft data');
    }
  }

  private saveDraftData(): void {
    const draft: DraftData = {
      formData: this.requestForm.value,
      selectedItems: this.selectedItems(),
      currentStep: this.currentStep(),
    };
    localStorage.setItem(this.getDraftKey(), JSON.stringify(draft));
  }

  clearDraft(): void {
    localStorage.removeItem(this.getDraftKey());
    this.requestForm.reset();
    this.selectedItems.set([]);
    this.currentStep.set(1);
    this.requestForm.patchValue({ urgency: 'normal' });
    this.showClearConfirm.set(false);
    this.showNotification('success', 'Draft cleared successfully!');
  }

  submitRequest(): void {
    if (!this.validateCurrentStep()) return;
    if (this.selectedItems().length === 0) {
      this.showNotification('error', 'Please add at least one item to the request');
      return;
    }
    if (!this.requestForm.valid) {
      this.showNotification('error', 'Please fill in all required fields');
      this.requestForm.markAllAsTouched();
      return;
    }
    const invalid = this.selectedItems().filter(i => !this.isGuid(i.itemId));
    if (invalid.length > 0) {
      this.showNotification('error', 'Some items have invalid IDs. Remove and re-add them from the catalog.');
      return;
    }

    if (this.isAdminProcurement()) {
      this.submitProcurementRequisition();
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    const formValue = this.requestForm.value;
    const editId = this.editingRequestId();
    if (editId) {
      this.serviceRequestService.update(editId, {
        id: editId,
        remarks: formValue.notes || '',
        items: this.selectedItems().map((item) => ({
          itemId: item.itemId,
          srDetailId: item.srDetailId,
          requestedQty: item.requestedQty,
          preferredShelfId: item.shelfId && this.isGuid(item.shelfId) ? item.shelfId : undefined,
        })),
      }).subscribe({
        next: (response) => {
          this.loading.set(false);
          if (response.success !== false) {
            this.signalRService.notifyLocalChange('ServiceRequest', 'updated', editId);
            this.showSuccessModal.set(true);
          } else {
            this.error.set(response.message || 'Failed to update service request');
            this.showNotification('error', this.error()!);
          }
        },
        error: (err: unknown) => {
          this.loading.set(false);
          const httpErr = err as { error?: { message?: string; title?: string } };
          const msg = httpErr?.error?.message || httpErr?.error?.title || 'Failed to update service request. Please try again.';
          this.error.set(msg);
          this.showNotification('error', msg);
        },
      });
      return;
    }

    const createRequest: CreateServiceRequestRequest = {
      department: formValue.department,
      purpose: formValue.purpose,
      urgency: formValue.urgency,
      notes: formValue.notes || '',
      items: this.selectedItems().map((item) => {
        const line: CreateServiceRequestItemRequest = {
          itemId: item.itemId,
          requestedQty: item.requestedQty,
        };
        if (item.shelfId && this.isGuid(item.shelfId)) {
          line.shelfId = item.shelfId;
        }
        return line;
      }),
    };

    this.serviceRequestService.create(createRequest).subscribe({
      next: (response) => {
        this.loading.set(false);
        if (response.success) {
          this.signalRService.notifyLocalChange('ServiceRequest', 'created', String(response.data ?? ''));
          localStorage.removeItem(this.getDraftKey());
          this.showSuccessModal.set(true);
        } else {
          this.error.set(response.message || 'Failed to create service request');
          this.showNotification('error', this.error()!);
        }
      },
      error: (err: unknown) => {
        this.loading.set(false);
        let msg = 'Failed to create service request. Please try again.';
        const httpErr = err as { status?: number; statusText?: string; error?: { errors?: Record<string, string | string[]>; message?: string; title?: string } };
        if (httpErr.error?.errors && typeof httpErr.error.errors === 'object') {
          const details = Object.keys(httpErr.error.errors).map(key => {
            const msgs = Array.isArray(httpErr.error!.errors![key]) ? (httpErr.error!.errors![key] as string[]).join(', ') : httpErr.error!.errors![key];
            return `• ${key}: ${msgs}`;
          });
          msg = 'Validation errors:\n' + details.join('\n');
        } else if (httpErr.error?.message) {
          msg = httpErr.error.message;
        } else if (httpErr.error?.title) {
          msg = httpErr.error.title;
        } else if (typeof httpErr.error === 'string') {
          msg = httpErr.error;
        }
        if (httpErr.status) msg = `[${httpErr.status}] ${msg}`;
        this.error.set(msg);
        this.showNotification('error', msg);
      },
    });
  }

  private submitProcurementRequisition(): void {
    this.loading.set(true);
    this.error.set(null);
    this.emailStatusMessage.set(null);
    this.mailtoFallbackUrl.set(null);

    if (!this.emailBody().trim()) {
      this.refreshFormalLetter();
    }

    const v = this.requestForm.value;
    const payload = {
      companyName: String(v.companyName || '').trim(),
      companyEmail: String(v.companyEmail || '').trim(),
      contactPerson: String(v.contactPerson || '').trim(),
      urgency: String(v.urgency || 'normal'),
      notes: String(v.notes || '').trim(),
      emailSubject: this.emailSubject().trim(),
      emailBody: this.emailBody().trim(),
      items: this.selectedItems().map((it) => ({
        itemId: it.itemId,
        itemName: it.itemName,
        sku: it.sku,
        unitOfMeasure: it.unitOfMeasure,
        currentStock: it.availableStock,
        minStock: it.minStock ?? 10,
        requestedQty: it.requestedQty,
      })),
    };

    this.procurementService.create(payload).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success && res.data) {
          this.savedProcurement.set(res.data);
          this.emailSubject.set(res.data.emailSubject);
          this.emailBody.set(res.data.emailBody);
          localStorage.removeItem(this.getDraftKey());
          this.signalRService.notifyLocalChange('ProcurementRequisition', 'created', res.data.id);
          this.showSuccessModal.set(true);
          this.showNotification('success', `Requisition ${res.data.requisitionNumber} created for ${res.data.companyName}`);
        } else {
          this.error.set(res.message || 'Failed to save requisition.');
          this.showNotification('error', this.error()!);
        }
      },
      error: (err: any) => {
        this.loading.set(false);
        const msg = err?.error?.message || 'Failed to save company requisition.';
        this.error.set(msg);
        this.showNotification('error', msg);
      },
    });
  }

  sendFormalEmail(): void {
    const saved = this.savedProcurement();
    const companyEmail = String(this.requestForm.get('companyEmail')?.value || saved?.companyEmail || '').trim();
    if (!companyEmail) {
      this.showNotification('error', 'Please enter a recipient Company Email address to send the formal letter.');
      return;
    }
    if (!saved) {
      this.showNotification('error', 'Submit the requisition first before sending the email.');
      return;
    }
    this.emailSending.set(true);
    this.emailStatusMessage.set(null);
    this.procurementService.sendEmail(saved.id, {
      companyEmail,
      subject: this.emailSubject(),
      body: this.emailBody(),
    }).subscribe({
      next: (res) => {
        this.emailSending.set(false);
        if (res.data?.record) {
          this.savedProcurement.set(res.data.record);
        }
        this.mailtoFallbackUrl.set(res.data?.mailtoUrl || null);
        if (res.data?.sent) {
          this.emailStatusMessage.set(`Email delivered to ${companyEmail}`);
          this.showNotification('success', `Formal requisition email sent to ${companyEmail}`);
        } else {
          this.emailStatusMessage.set(res.message || 'SMTP delivery failed. You can open in your mail client or download the PDF.');
          this.showNotification('info', this.emailStatusMessage()!);
        }
      },
      error: (err: any) => {
        this.emailSending.set(false);
        const msg = err?.error?.message || 'Could not send email via server.';
        this.emailStatusMessage.set(msg);
        this.showNotification('error', msg);
      },
    });
  }

  copyLetterToClipboard(): void {
    const text = `Subject: ${this.emailSubject()}\n\n${this.emailBody()}`;
    navigator.clipboard?.writeText(text).then(() => {
      this.showNotification('success', 'Formal email letter copied to clipboard.');
    });
  }

  async downloadCurrentPdf(): Promise<void> {
    const saved = this.savedProcurement();
    const v = this.requestForm.value;
    await this.procurementService.downloadCompanyPdf({
      requisitionNumber: saved?.requisitionNumber || 'DRAFT',
      companyName: saved?.companyName || String(v.companyName || 'Company'),
      companyEmail: saved?.companyEmail || String(v.companyEmail || ''),
      contactPerson: saved?.contactPerson || String(v.contactPerson || ''),
      urgency: saved?.urgency || String(v.urgency || 'normal'),
      createdAt: saved?.createdAt,
      createdBy: saved?.createdBy,
      emailSubject: this.emailSubject(),
      emailBody: this.emailBody(),
      items: saved?.items ?? this.selectedItems().map((it) => ({
        itemId: it.itemId,
        itemName: it.itemName,
        sku: it.sku,
        unitOfMeasure: it.unitOfMeasure,
        currentStock: it.availableStock,
        minStock: it.minStock ?? 10,
        requestedQty: it.requestedQty,
      })),
    });
  }

  private getRequestsBaseRoute(): string {
    return this.router.url.startsWith('/storekeeper') ? '/storekeeper/requests' : '/admin/requisitions';
  }

  navigateToList(): void {
    this.showSuccessModal.set(false);
    this.router.navigate([this.getRequestsBaseRoute()]);
  }

  cancel(): void {
    this.showCancelConfirm.set(true);
  }

  confirmCancel(): void {
    this.showCancelConfirm.set(false);
    this.router.navigate([this.getRequestsBaseRoute()]);
  }

  private showNotification(type: 'success' | 'error' | 'info', message: string): void {
    this.notification.set({ type, message });
    setTimeout(() => this.notification.set(null), 4000);
  }

  dismissNotification(): void {
    this.notification.set(null);
  }

  formatDate(iso: string): string {
    if (!iso) return '\u2014';
    const d = new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
}
