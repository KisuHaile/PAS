import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AbstractControl,
  FormsModule,
  ReactiveFormsModule,
  FormBuilder,
  FormGroup,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { SupplierService } from '../../services/supplier.service';
import { SuppliersService } from '../../../../../core/services/suppliers.service';
import { CategoriesService } from '../../../../../core/services/categories.service';
import { PropertyTypesService } from '../../../../../core/services/property-types.service';
import { PropertyCategoriesService } from '../../../../../core/services/property-categories.service';
import { SignalRService } from '../../../../../core/services/signalr.service';
import { SupplierModel, CreateSupplierRequest, UpdateSupplierRequest } from '../../models/supplier.model';
import { DEFAULT_COUNTRY_CODE, ensureCountryCode, normalizePhoneForSubmit } from '../../../../../core/utils/phone-number.util';
import { LocationMapPickerComponent, MapPickedLocation } from '../../../../../shared/components/location-map-picker/location-map-picker.component';

/** TIN must be unique; empty or short values must never be sent — backend treats '' as duplicate. */
function tinOptionalMin3(control: AbstractControl): ValidationErrors | null {
  const v = String(control.value ?? '').trim();
  if (!v) {
    return null;
  }
  return v.length >= 3 ? null : { minlength: { requiredLength: 3, actualLength: v.length } };
}

function resolveTinForApi(raw: string | undefined | null): string {
  const t = String(raw ?? '').trim();
  if (t.length >= 3) {
    return t;
  }
  return `PAS-TIN-${Date.now()}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
}

function coerceBool(v: unknown): boolean {
  if (v === true || v === 'true') {
    return true;
  }
  if (v === false || v === 'false') {
    return false;
  }
  return true;
}

@Component({
  selector: 'app-supplier-form',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, LocationMapPickerComponent],
  templateUrl: './supplier-form.component.html',
  styleUrls: ['./supplier-form.component.scss']
})
export class SupplierFormComponent implements OnInit {
  supplierForm!: FormGroup;
  isEditMode = false;
  supplierId: string | null = null;
  isLoading = false;
  showMapPicker = false;
  mapLat = '';
  mapLng = '';
  propertyTypesList: { id: string; name: string }[] = [];
  categoriesList: { id: string; name: string; label: string }[] = [];
  private pendingSupplyMapping: {
    propertyTypeId?: string;
    propertyCategoryId?: string;
    categoryId?: string;
    propertyCategoryName?: string;
    categoryName?: string;
  } | null = null;

  constructor(
    private fb: FormBuilder,
    private supplierService: SupplierService,
    private suppliersApi: SuppliersService,
    private categoriesService: CategoriesService,
    private propertyTypesService: PropertyTypesService,
    private propertyCategoriesService: PropertyCategoriesService,
    private signalRService: SignalRService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.initializeForm();
    this.loadClassifications();
    this.checkEditMode();
  }

  private loadClassifications(): void {
    forkJoin({
      typesRes: this.propertyTypesService.getAll().pipe(catchError(() => of({ data: [] }))),
      propCatsRes: this.propertyCategoriesService.getAll().pipe(catchError(() => of({ data: [] }))),
      catsRes: this.categoriesService.getAllIncludingSubcategories().pipe(catchError(() => of({ data: [] }))),
    }).subscribe({
      next: ({ typesRes, propCatsRes, catsRes }: any) => {
        const typeRows = Array.isArray(typesRes?.data) ? typesRes.data : (typesRes?.data?.items ?? []);
        this.propertyTypesList = (typeRows || []).map((t: any) => ({
          id: String(t.id),
          name: String(t.name || t.typeName || ''),
        }));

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
        this.categoriesList = Array.from(merged.values()).sort((a, b) => a.label.localeCompare(b.label));
        this.applyPendingSupplyMapping();
      },
    });
  }

  private initializeForm(): void {
    this.supplierForm = this.fb.group({
      name: ['', [Validators.required, Validators.minLength(2)]],
      contactPerson: [''],
      email: ['', [Validators.email]],
      phone: [DEFAULT_COUNTRY_CODE],
      address: [''],
      tin: ['', [tinOptionalMin3]],
      propertyTypeId: ['', [Validators.required]],
      supplyCategoryId: [''],
      isActive: [true]
    });
  }

  private checkEditMode(): void {
    this.route.paramMap.subscribe((params) => {
      this.supplierId = params.get('id');
      if (this.supplierId) {
        this.isEditMode = true;
        this.loadSupplier(this.supplierId);
      } else {
        this.isEditMode = false;
      }
    });
  }

  private applyPendingSupplyMapping(): void {
    const m = this.pendingSupplyMapping;
    if (!m) return;
    const patch: any = {};
    if (m.propertyTypeId) {
      patch.propertyTypeId = String(m.propertyTypeId);
    }
    const rawCatId = m.propertyCategoryId || m.categoryId || '';
    const rawCatName = (m.propertyCategoryName || m.categoryName || '').trim().toLowerCase();
    if (rawCatId) {
      const byId = this.categoriesList.find((c) => c.id.toLowerCase() === String(rawCatId).toLowerCase());
      if (byId) {
        patch.supplyCategoryId = byId.id;
      } else if (rawCatName) {
        const byName = this.categoriesList.find((c) => c.name.toLowerCase() === rawCatName || c.label.toLowerCase() === rawCatName);
        patch.supplyCategoryId = byName ? byName.id : String(rawCatId);
      } else {
        patch.supplyCategoryId = String(rawCatId);
      }
    } else if (rawCatName) {
      const byName = this.categoriesList.find((c) => c.name.toLowerCase() === rawCatName || c.label.toLowerCase() === rawCatName);
      if (byName) patch.supplyCategoryId = byName.id;
    }
    if (Object.keys(patch).length > 0) {
      this.supplierForm.patchValue(patch);
    }
  }

  private loadSupplier(id: string): void {
    this.isLoading = true;
    this.supplierService.getById(id).subscribe({
      next: (response) => {
        if (response.success !== false && response.data && Object.keys(response.data).length) {
          const s: any = response.data;
          this.supplierForm.patchValue({
            name: s.name || s.supplierName || '',
            contactPerson: s.contactPerson || '',
            email: s.email || '',
            phone: s.phone || s.phoneNumber ? ensureCountryCode(s.phone || s.phoneNumber) : DEFAULT_COUNTRY_CODE,
            address: s.address || '',
            tin: s.tin || s.tinNumber || '',
            isActive: coerceBool(s.isActive),
          });
        }
        this.suppliersApi.getSupplyCategories().subscribe({
          next: (catRes) => {
            const match = (catRes?.data ?? []).find((m) => String(m.supplierId).toLowerCase() === id.toLowerCase());
            if (match) {
              this.pendingSupplyMapping = {
                propertyTypeId: match.propertyTypeId ? String(match.propertyTypeId) : '',
                propertyCategoryId: match.propertyCategoryId ? String(match.propertyCategoryId) : '',
                categoryId: match.categoryId ? String(match.categoryId) : '',
                propertyCategoryName: match.propertyCategoryName || '',
                categoryName: match.categoryName || '',
              };
              this.applyPendingSupplyMapping();
            }
          },
          error: () => {},
        });
        this.isLoading = false;
      },
      error: (error) => {
        console.error('Error loading supplier:', error);
        this.isLoading = false;
      }
    });
  }

  onMapLocationPicked(picked: MapPickedLocation): void {
    this.mapLat = picked.latitude;
    this.mapLng = picked.longitude;
    const label = picked.displayName || picked.addressLine1 || picked.city;
    const addressValue = label
      ? `${label} (${picked.latitude}, ${picked.longitude})`
      : `${picked.latitude}, ${picked.longitude}`;
    this.supplierForm.patchValue({ address: addressValue });
  }

  onSubmit(): void {
    if (this.supplierForm.invalid) {
      this.supplierForm.markAllAsTouched();
      return;
    }

    this.isLoading = true;

    if (this.isEditMode && this.supplierId) {
      this.updateSupplier();
    } else {
      this.createSupplier();
    }
  }

  private createSupplier(): void {
    const formValue = this.supplierForm.value;
    const tinValue = resolveTinForApi(formValue.tin);

    const request: CreateSupplierRequest = {
      name: String(formValue.name ?? '').trim(),
      tin: tinValue,
    };
    const cp = formValue.contactPerson?.trim();
    if (cp) {
      request.contactPerson = cp;
    }
    const em = formValue.email?.trim();
    if (em) {
      request.email = em;
    }
    const ph = normalizePhoneForSubmit(formValue.phone);
    if (ph) {
      request.phone = ph;
    }
    const ad = formValue.address?.trim();
    if (ad) {
      request.address = ad;
    }
    
    this.supplierService.create(request).subscribe({
      next: (response) => {
        const createdId = String(response.data ?? '');
        const typeId = formValue.propertyTypeId || null;
        const typeObj = this.propertyTypesList.find((t) => t.id === typeId);
        const catId = formValue.supplyCategoryId || null;
        const cat = this.categoriesList.find((c) => c.id === catId);
        const finishCreate = () => {
          this.isLoading = false;
          if (response.success !== false) {
            this.signalRService.notifyLocalChange('Supplier', 'created', createdId);
            alert('Supplier created successfully!');
            this.router.navigate(['/admin/receiving/suppliers']);
          } else {
            alert('Error creating supplier: ' + (response.message || 'Unknown error'));
          }
        };
        if (response.success !== false && createdId && (typeId || catId)) {
          this.suppliersApi.setSupplyCategory(createdId, {
            propertyTypeId: typeId,
            propertyTypeName: typeObj?.name || '',
            propertyCategoryId: catId,
            propertyCategoryName: cat?.name || '',
            categoryId: catId,
            categoryName: cat?.name || '',
          }).subscribe({
            next: finishCreate,
            error: finishCreate,
          });
        } else {
          finishCreate();
        }
      },
      error: (error) => {
        this.isLoading = false;
        console.error('Error creating supplier:', error);
        
        let errorMessage = 'Error creating supplier. ';
        if (error.status === 0) {
          errorMessage += 'Cannot connect to server. Please check if the backend is running.';
        } else if (error.status === 404) {
          errorMessage += 'API endpoint not found (404). The Suppliers endpoint may not exist on the backend.';
        } else if (error.status === 400) {
          errorMessage += 'Bad request. Please check your input data. ';
          if (error.error?.message) {
            errorMessage += error.error.message;
          }
          if (error.error?.errors) {
            errorMessage += ' Details: ' + JSON.stringify(error.error.errors);
          }
        } else if (error.status === 500) {
          errorMessage += 'Server error (500). Please try again later.';
        } else {
          errorMessage += `HTTP Error ${error.status}: ${error.statusText || 'Unknown error'}`;
        }
        
        if (error.error) {
          console.error('Error details:', error.error);
        }
        
        alert(errorMessage);
      }
    });
  }

  private updateSupplier(): void {
    const formValue = this.supplierForm.value;
    console.log('Update supplier form value:', JSON.stringify(formValue, null, 2));
    
    // Build request - only include fields that have values
    const request: any = {};
    
    // Only include fields that have changed
    if (formValue.name) {
      request.name = formValue.name;
    }
    if (formValue.contactPerson && formValue.contactPerson.trim()) {
      request.contactPerson = formValue.contactPerson.trim();
    }
    if (formValue.email && formValue.email.trim()) {
      request.email = formValue.email.trim();
    }
    const updatePhone = normalizePhoneForSubmit(formValue.phone);
    if (updatePhone) {
      request.phone = updatePhone;
    }
    if (formValue.address && formValue.address.trim()) {
      request.address = formValue.address.trim();
    }
    if (formValue.tin !== undefined && formValue.tin !== null) {
      if (formValue.tin.trim()) {
        request.tin = formValue.tin.trim();
      }
    }
    if (formValue.isActive !== undefined) {
      request.isActive = coerceBool(formValue.isActive);
    }
    
    console.log('Update request payload:', JSON.stringify(request, null, 2));
    
    this.supplierService.update(this.supplierId!, request).subscribe({
      next: (response) => {
        const typeId = formValue.propertyTypeId || null;
        const typeObj = this.propertyTypesList.find((t) => t.id === typeId);
        const catId = formValue.supplyCategoryId || null;
        const cat = this.categoriesList.find((c) => c.id === catId);
        const finishUpdate = () => {
          this.isLoading = false;
          if (response.success !== false) {
            this.signalRService?.notifyLocalChange('Supplier', 'updated', this.supplierId || '');
            alert('Supplier updated successfully!');
            this.router.navigate(['/admin/receiving/suppliers']);
          } else {
            alert('Error updating supplier: ' + response.message);
          }
        };
        if (response.success !== false && this.supplierId) {
          this.suppliersApi.setSupplyCategory(this.supplierId, {
            propertyTypeId: typeId,
            propertyTypeName: typeObj?.name || '',
            propertyCategoryId: catId,
            propertyCategoryName: cat?.name || '',
            categoryId: catId,
            categoryName: cat?.name || '',
          }).subscribe({
            next: finishUpdate,
            error: finishUpdate,
          });
        } else {
          finishUpdate();
        }
      },
      error: (error) => {
        this.isLoading = false;
        console.error('Error updating supplier:', error);
        alert('Error updating supplier. Please try again.');
      }
    });
  }

  onPhoneBlur(): void {
    const val = this.supplierForm.get('phone')?.value;
    this.supplierForm.patchValue({ phone: ensureCountryCode(val) });
  }

  onCancel(): void {
    this.router.navigate(['/admin/receiving/suppliers']);
  }

  get f() {
    return this.supplierForm.controls;
  }
}