import { Component, DestroyRef, signal, computed, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { SupplierModel } from '../../models/supplier.model';
import { SuppliersService, SupplierCategoryMappingDto } from '../../../../../core/services/suppliers.service';
import { CategoriesService } from '../../../../../core/services/categories.service';
import { PropertyTypesService } from '../../../../../core/services/property-types.service';
import { PropertyCategoriesService } from '../../../../../core/services/property-categories.service';
import { SignalRService } from '../../../../../core/services/signalr.service';
import { DEFAULT_COUNTRY_CODE, ensureCountryCode, normalizePhoneForSubmit } from '../../../../../core/utils/phone-number.util';
import { LocationMapPickerComponent, MapPickedLocation } from '../../../../../shared/components/location-map-picker/location-map-picker.component';

@Component({
  selector: 'app-supplier-list',
  standalone: true,
  imports: [CommonModule, FormsModule, LocationMapPickerComponent],
  templateUrl: './supplier-list.component.html',
  styleUrls: ['./supplier-list.component.scss']
})
export class SupplierListComponent implements OnInit {
  private readonly suppliersService = inject(SuppliersService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly propertyTypesService = inject(PropertyTypesService);
  private readonly propertyCategoriesService = inject(PropertyCategoriesService);
  private readonly signalRService = inject(SignalRService);
  private readonly destroyRef = inject(DestroyRef);

  suppliers = signal<SupplierModel[]>([]);
  propertyTypesList = signal<{ id: string; name: string }[]>([]);
  categoriesList = signal<{ id: string; name: string; label: string }[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);

  searchQuery = signal('');
  statusFilter = signal('All');
  locationFilter = signal('All');
  currentPage = signal(1);
  rowsPerPage = signal(10);

  viewMode = signal<'table' | 'grid'>('table');

  showDetailModal = signal(false);
  selectedSupplier = signal<SupplierModel | null>(null);

  showFormModal = signal(false);
  formMode = signal<'add' | 'edit'>('add');
  formData = signal<Partial<SupplierModel>>({});
  showMapPicker = signal(false);
  mapLat = signal('');
  mapLng = signal('');

  showDeleteConfirm = signal(false);
  deleteTarget = signal<SupplierModel | null>(null);

  notification = signal<{ type: 'success' | 'error'; message: string } | null>(null);

  summaryStats = computed(() => {
    const all = this.suppliers();
    return {
      total: all.length,
      activeCount: all.filter(s => s.isActive).length,
      inactiveCount: all.filter(s => !s.isActive).length,
      withContact: all.filter(s => s.contactPerson && s.contactPerson.trim() !== '').length,
    };
  });

  locations = computed(() => {
    const locs = new Set<string>();
    this.suppliers().forEach(s => {
      if (s.address) {
        const loc = s.address.split(',')[0].trim();
        if (loc) locs.add(loc);
      }
    });
    return ['All', ...Array.from(locs).sort()];
  });

  filteredSuppliers = computed(() => {
    let result = [...this.suppliers()];
    const q = this.searchQuery().toLowerCase().trim();
    if (q) {
      result = result.filter(s =>
        s.name.toLowerCase().includes(q) ||
        (s.email && s.email.toLowerCase().includes(q)) ||
        (s.contactPerson && s.contactPerson.toLowerCase().includes(q))
      );
    }
    if (this.statusFilter() !== 'All') {
      const active = this.statusFilter() === 'Active';
      result = result.filter(s => s.isActive === active);
    }
    if (this.locationFilter() !== 'All') {
      const locFilter = this.locationFilter();
      result = result.filter(s => {
        if (!s.address) return false;
        return s.address.split(',')[0].trim() === locFilter;
      });
    }
    return result;
  });

  pagedSuppliers = computed(() => {
    const start = (this.currentPage() - 1) * this.rowsPerPage();
    return this.filteredSuppliers().slice(start, start + this.rowsPerPage());
  });

  totalPages = computed(() => Math.max(1, Math.ceil(this.filteredSuppliers().length / this.rowsPerPage())));

  displayRange = computed(() => {
    const total = this.filteredSuppliers().length;
    if (total === 0) return { start: 0, end: 0 };
    const start = (this.currentPage() - 1) * this.rowsPerPage() + 1;
    const end = Math.min(this.currentPage() * this.rowsPerPage(), total);
    return { start, end };
  });

  ngOnInit(): void {
    this.loadCategories();
    this.loadSuppliers();
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (evt.entityType === 'Supplier') {
          this.loadSuppliers();
        }
        if (evt.entityType === 'Category' || evt.entityType === 'PropertyCategory' || evt.entityType === 'PropertyType') {
          this.loadCategories();
        }
      });
  }

  private loadCategories(): void {
    forkJoin({
      typesRes: this.propertyTypesService.getAll().pipe(catchError(() => of({ data: [] }))),
      propCatsRes: this.propertyCategoriesService.getAll().pipe(catchError(() => of({ data: [] }))),
      catsRes: this.categoriesService.getAllIncludingSubcategories().pipe(catchError(() => of({ data: [] }))),
    }).subscribe({
      next: ({ typesRes, propCatsRes, catsRes }: any) => {
        const typeRows = Array.isArray(typesRes?.data) ? typesRes.data : (typesRes?.data?.items ?? []);
        this.propertyTypesList.set(
          (typeRows || []).map((t: any) => ({
            id: String(t.id),
            name: String(t.name || t.typeName || ''),
          })),
        );

        const propCats = Array.isArray(propCatsRes?.data) ? propCatsRes.data : (propCatsRes?.data?.items ?? []);
        const cats = Array.isArray(catsRes?.data) ? catsRes.data : (catsRes?.data?.items ?? []);
        const merged = new Map<string, { id: string; name: string; label: string }>();
        const seenNames = new Set<string>();
        for (const c of cats || []) {
          const id = String(c.id);
          const name = String(c.name || c.categoryName || '').trim();
          if (!name) continue;
          const label = c.parentCategoryName ? `${c.parentCategoryName} > ${name}` : name;
          const key = label.toLowerCase();
          if (!seenNames.has(key)) {
            seenNames.add(key);
            merged.set(id.toLowerCase(), { id, name, label });
          }
        }
        for (const pc of propCats || []) {
          const id = String(pc.id);
          const name = String(pc.name || '').trim();
          if (!name) continue;
          const key = name.toLowerCase();
          if (!seenNames.has(key) && !merged.has(id.toLowerCase())) {
            seenNames.add(key);
            merged.set(id.toLowerCase(), { id, name, label: name });
          }
        }
        this.categoriesList.set(Array.from(merged.values()).sort((a, b) => a.label.localeCompare(b.label)));
      },
    });
  }

  loadSuppliers(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({
      supRes: this.suppliersService.getAll(),
      catRes: this.suppliersService.getSupplyCategories().pipe(catchError(() => of({ success: true, data: [] as SupplierCategoryMappingDto[] }))),
    }).subscribe({
      next: ({ supRes, catRes }: any) => {
        const list = Array.isArray(supRes?.data) ? supRes.data : (supRes?.data?.items ?? []);
        const catMap = new Map<string, SupplierCategoryMappingDto>();
        for (const m of (catRes?.data ?? [])) {
          if (m.supplierId) catMap.set(String(m.supplierId).toLowerCase(), m);
        }
        const mapped: SupplierModel[] = list.map((s: any) => {
          const mapEntry = catMap.get(String(s.id).toLowerCase());
          const fallbackCat = mapEntry?.derivedCategories?.[0] || '';
          const catId = mapEntry?.propertyCategoryId || mapEntry?.categoryId;
          const catName = mapEntry?.propertyCategoryName || mapEntry?.categoryName || fallbackCat || '';
          return {
            id: String(s.id),
            name: s.supplierName || s.name || 'Unnamed Supplier',
            contactPerson: s.contactPerson,
            email: s.email,
            phone: s.phone || s.phoneNumber,
            address: s.address,
            tin: s.tinNumber || s.tin || s.taxId,
            isActive: s.isActive !== false,
            propertyTypeId: mapEntry?.propertyTypeId ? String(mapEntry.propertyTypeId) : '',
            propertyTypeName: mapEntry?.propertyTypeName || '',
            supplyCategoryId: catId ? String(catId) : '',
            supplyCategoryName: catName,
          };
        });
        this.suppliers.set(mapped);
        this.loading.set(false);
      },
      error: () => {
        this.suppliers.set([]);
        this.error.set('Could not load suppliers from server.');
        this.loading.set(false);
      }
    });
  }

  getInitials(name: string): string {
    return name.split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2);
  }

  getAvatarColor(name: string): string {
    const colors = ['#6366f1', '#059669', '#7c3aed', '#d97706', '#dc2626', '#0891b2', '#db2777', '#ea580c'];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  }

  onSearch(e: Event): void {
    this.searchQuery.set((e.target as HTMLInputElement).value);
    this.currentPage.set(1);
  }

  onStatusFilter(e: Event): void {
    this.statusFilter.set((e.target as HTMLSelectElement).value);
    this.currentPage.set(1);
  }

  onLocationFilter(e: Event): void {
    this.locationFilter.set((e.target as HTMLSelectElement).value);
    this.currentPage.set(1);
  }

  onRowsPerPageChange(e: Event): void {
    this.rowsPerPage.set(+(e.target as HTMLSelectElement).value);
    this.currentPage.set(1);
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.statusFilter.set('All');
    this.locationFilter.set('All');
    this.currentPage.set(1);
  }

  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
    }
  }

  toggleViewMode(): void {
    this.viewMode.set(this.viewMode() === 'table' ? 'grid' : 'table');
  }

  openDetailModal(supplier: SupplierModel): void {
    this.selectedSupplier.set(supplier);
    this.showDetailModal.set(true);
  }

  closeDetailModal(): void {
    this.showDetailModal.set(false);
    this.selectedSupplier.set(null);
  }

  openAddModal(): void {
    this.formMode.set('add');
    this.showMapPicker.set(false);
    this.mapLat.set('');
    this.mapLng.set('');
    this.formData.set({ id: '', name: '', contactPerson: '', email: '', phone: DEFAULT_COUNTRY_CODE, address: '', tin: '', isActive: true, propertyTypeId: '', propertyTypeName: '', supplyCategoryId: '', supplyCategoryName: '' });
    this.showFormModal.set(true);
  }

  openEditModal(supplier: SupplierModel): void {
    this.formMode.set('edit');
    this.showMapPicker.set(false);
    this.mapLat.set('');
    this.mapLng.set('');
    this.formData.set({ ...supplier, phone: ensureCountryCode(supplier.phone) });
    this.showFormModal.set(true);
  }

  onMapLocationPicked(picked: MapPickedLocation): void {
    this.mapLat.set(picked.latitude);
    this.mapLng.set(picked.longitude);
    const label = picked.displayName || picked.addressLine1 || picked.city;
    const addressValue = label
      ? `${label} (${picked.latitude}, ${picked.longitude})`
      : `${picked.latitude}, ${picked.longitude}`;
    this.formData.update(d => ({ ...d, address: addressValue }));
  }

  closeFormModal(): void {
    this.showFormModal.set(false);
    this.showMapPicker.set(false);
    this.formData.set({});
  }

  saveSupplier(): void {
    const data = this.formData();
    if (!data.name || data.name.trim() === '') {
      this.notification.set({ type: 'error', message: 'Supplier name is required.' });
      this.autoDismissNotification();
      return;
    }
    if (!data.propertyTypeId) {
      this.notification.set({ type: 'error', message: 'Property Type is required.' });
      this.autoDismissNotification();
      return;
    }
    const typeId = data.propertyTypeId || null;
    const typeObj = this.propertyTypesList().find((t) => t.id === typeId);
    const catId = data.supplyCategoryId || null;
    const catObj = this.categoriesList().find((c) => c.id === catId);
    const classificationPayload = {
      propertyTypeId: typeId,
      propertyTypeName: typeObj?.name || '',
      propertyCategoryId: catId,
      propertyCategoryName: catObj?.name || '',
      categoryId: catId,
      categoryName: catObj?.name || '',
    };
    const payload = {
      supplierName: data.name.trim(),
      contactPerson: data.contactPerson?.trim() || undefined,
      email: data.email?.trim() || undefined,
      phone: normalizePhoneForSubmit(data.phone) || undefined,
      address: data.address?.trim() || undefined,
      tinNumber: data.tin?.trim() || `PAS-TIN-${Date.now()}`,
      isActive: data.isActive ?? true,
    };
    if (this.formMode() === 'add') {
      this.suppliersService.create(payload).subscribe({
        next: (res: any) => {
          const newId = String(res?.data ?? '');
          const afterCat = () => {
            this.signalRService.notifyLocalChange('Supplier', 'created', newId);
            this.notification.set({ type: 'success', message: `Supplier "${payload.supplierName}" created successfully!` });
            this.closeFormModal();
            this.autoDismissNotification();
            this.loadSuppliers();
          };
          if (newId && (typeId || catId)) {
            this.suppliersService.setSupplyCategory(newId, classificationPayload).subscribe({
              next: afterCat,
              error: afterCat,
            });
          } else {
            afterCat();
          }
        },
        error: (err: any) => {
          this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to create supplier.' });
          this.autoDismissNotification();
        }
      });
    } else if (data.id) {
      this.suppliersService.update({ id: String(data.id), ...payload }).subscribe({
        next: () => {
          const afterCat = () => {
            this.signalRService.notifyLocalChange('Supplier', 'updated', String(data.id));
            this.notification.set({ type: 'success', message: `Supplier "${payload.supplierName}" updated successfully!` });
            this.closeFormModal();
            this.autoDismissNotification();
            this.loadSuppliers();
          };
          this.suppliersService.setSupplyCategory(String(data.id), classificationPayload).subscribe({
            next: afterCat,
            error: afterCat,
          });
        },
        error: (err: any) => {
          this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to update supplier.' });
          this.autoDismissNotification();
        }
      });
    }
  }

  updateFormPropertyType(e: Event): void {
    const val = (e.target as HTMLSelectElement).value;
    const pt = this.propertyTypesList().find((t) => t.id === val);
    this.formData.update(f => ({ ...f, propertyTypeId: val, propertyTypeName: pt?.name || '' }));
  }

  updateFormSupplyCategory(e: Event): void {
    const val = (e.target as HTMLSelectElement).value;
    const cat = this.categoriesList().find((c) => c.id === val);
    this.formData.update(f => ({ ...f, supplyCategoryId: val, supplyCategoryName: cat?.name || '' }));
  }

  updateFormName(e: Event): void {
    this.formData.update(f => ({ ...f, name: (e.target as HTMLInputElement).value }));
  }

  updateFormContactPerson(e: Event): void {
    this.formData.update(f => ({ ...f, contactPerson: (e.target as HTMLInputElement).value }));
  }

  updateFormEmail(e: Event): void {
    this.formData.update(f => ({ ...f, email: (e.target as HTMLInputElement).value }));
  }

  updateFormPhone(e: Event): void {
    this.formData.update(f => ({ ...f, phone: (e.target as HTMLInputElement).value }));
  }

  updateFormAddress(e: Event): void {
    this.formData.update(f => ({ ...f, address: (e.target as HTMLTextAreaElement).value }));
  }

  updateFormTin(e: Event): void {
    this.formData.update(f => ({ ...f, tin: (e.target as HTMLInputElement).value }));
  }

  updateFormIsActive(e: Event): void {
    this.formData.update(f => ({ ...f, isActive: (e.target as HTMLSelectElement).value === 'true' }));
  }

  confirmDelete(supplier: SupplierModel): void {
    this.deleteTarget.set(supplier);
    this.showDeleteConfirm.set(true);
  }

  cancelDelete(): void {
    this.showDeleteConfirm.set(false);
    this.deleteTarget.set(null);
  }

  executeDelete(): void {
    const target = this.deleteTarget();
    if (!target) return;
    this.suppliersService.delete(target.id).subscribe({
      next: () => {
        this.signalRService.notifyLocalChange('Supplier', 'deleted', target.id);
        this.notification.set({ type: 'success', message: `Supplier "${target.name}" deleted successfully!` });
        this.cancelDelete();
        this.autoDismissNotification();
        this.loadSuppliers();
      },
      error: (err: any) => {
        this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to delete supplier.' });
        this.cancelDelete();
        this.autoDismissNotification();
      }
    });
  }

  exportCsv(): void {
    const header = ['Name', 'Contact Person', 'Email', 'Phone', 'Address', 'TIN', 'Status'];
    const rows = this.filteredSuppliers().map(s =>
      [
        `"${(s.name || '').replace(/"/g, '""')}"`,
        `"${(s.contactPerson || '').replace(/"/g, '""')}"`,
        `"${(s.email || '').replace(/"/g, '""')}"`,
        `"${(s.phone || '').replace(/"/g, '""')}"`,
        `"${(s.address || '').replace(/"/g, '""')}"`,
        `"${(s.tin || '').replace(/"/g, '""')}"`,
        s.isActive ? 'Active' : 'Inactive',
      ].join(',')
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'suppliers.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  private autoDismissNotification(): void {
    setTimeout(() => this.notification.set(null), 4000);
  }

  dismissNotification(): void {
    this.notification.set(null);
  }
}
