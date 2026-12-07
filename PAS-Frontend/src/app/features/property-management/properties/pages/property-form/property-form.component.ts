import { Component, DestroyRef, OnInit, computed, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { PropertiesService } from '../../../../../core/services/properties.service';
import { PropertyTypesService } from '../../../../../core/services/property-types.service';
import { PropertyCategoriesService } from '../../../../../core/services/property-categories.service';
import { LocationsService, LocationDetailMetadataDto } from '../../../../../core/services/locations.service';
import { SafetyBoxesService } from '../../../../../core/services/safety-boxes.service';
import { SignalRService } from '../../../../../core/services/signalr.service';
import { QrCodeService, DecodedQrPayload } from '../../../../../core/services/qr-code.service';
import { QrScannerModalComponent } from '../../../../../shared/components/qr-scanner-modal/qr-scanner-modal.component';
import { LocationMapPickerComponent, MapPickedLocation } from '../../../../../shared/components/location-map-picker/location-map-picker.component';
import { findBestMatchingLocationId, formatPinnedLocationLabel } from '../../../../../core/utils/location-map.util';

interface FormData {
  tagNumber: string;
  propertyName: string;
  serialNumber: string;
  modelNumber: string;
  description: string;
  qrCode: string;
  propertyType: string;
  category: string;
  unitPrice: number;
  quantity: number;
  totalValue: number;
  currency: string;
  purchaseDate: string;
  poNumber: string;
  supplier: string;
  location: string;
  safetyBox: string;
  shelf: string;
  warrantyStart: string;
  warrantyEnd: string;
  maintenanceSchedule: string;
  assignedTo: string;
  notes: string;
}

@Component({
  selector: 'app-property-form',
  standalone: true,
  imports: [CommonModule, FormsModule, QrScannerModalComponent, LocationMapPickerComponent],
  templateUrl: './property-form.component.html',
  styleUrls: ['./property-form.component.scss']
})
export class PropertyFormComponent implements OnInit {
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private propertiesService = inject(PropertiesService);
  private propertyTypesService = inject(PropertyTypesService);
  private propertyCategoriesService = inject(PropertyCategoriesService);
  private locationsService = inject(LocationsService);
  private safetyBoxesService = inject(SafetyBoxesService);
  private signalRService = inject(SignalRService);
  private qrCodeService = inject(QrCodeService);
  private destroyRef = inject(DestroyRef);

  editingId = signal<string | null>(null);
  isEditMode = computed(() => !!this.editingId());
  isSubmitting = signal(false);
  showQrScanner = signal(false);
  showMapPicker = signal(false);
  mapLat = signal('');
  mapLng = signal('');
  lastPinnedMapLocation = signal<MapPickedLocation | null>(null);
  creatingPinnedLocation = signal(false);
  qrPreviewUrl = signal<string | null>(null);
  decodedQr = signal<DecodedQrPayload | null>(null);
  currentStep = signal(1);
  readonly totalSteps = 4;

  formData = signal<FormData>({
    tagNumber: '',
    propertyName: '',
    serialNumber: '',
    modelNumber: '',
    description: '',
    qrCode: '',
    propertyType: '',
    category: '',
    unitPrice: 0,
    quantity: 1,
    totalValue: 0,
    currency: 'ETB',
    purchaseDate: new Date().toISOString().split('T')[0],
    poNumber: '',
    supplier: '',
    location: '',
    safetyBox: '',
    shelf: '',
    warrantyStart: '',
    warrantyEnd: '',
    maintenanceSchedule: 'Every 6 months',
    assignedTo: '',
    notes: ''
  });

  propertyTypes = signal<{ value: string; label: string; icon: string }[]>([]);
  categories = signal<{ value: string; label: string }[]>([]);
  suppliers = [
    { value: 'tech-solutions', label: 'Tech Solutions PLC' },
    { value: 'office-depot', label: 'Office Depot Trading' },
    { value: 'global-suppliers', label: 'Global Suppliers Inc' }
  ];
  locations = signal<{ value: string; label: string; locationType: string; isActive: boolean; latitude?: string; longitude?: string; city?: string }[]>([]);
  selectedLocationType = signal<string>('');
  availableLocationTypes = computed(() => {
    const types = Array.from(
      new Set(
        this.locations()
          .filter((l) => l.isActive !== false || l.value === this.formData().location)
          .map((l) => l.locationType)
          .filter(Boolean),
      ),
    );
    return types;
  });
  filteredLocations = computed(() => {
    const typeFilter = this.selectedLocationType();
    const currentLocId = this.formData().location;
    return this.locations().filter((l) => {
      const isSelectable = l.isActive !== false || l.value === currentLocId;
      const matchesType = !typeFilter || l.locationType === typeFilter;
      return isSelectable && matchesType;
    });
  });
  safetyBoxes = signal<{ value: string; label: string; locationId?: string; totalShelves?: number }[]>([]);
  filteredSafetyBoxes = computed(() => {
    const selectedLoc = this.formData().location;
    const currentBox = this.formData().safetyBox;
    return this.safetyBoxes().filter(
      (b) => b.value === 'none' || !selectedLoc || b.locationId === selectedLoc || b.value === currentBox,
    );
  });
  shelves = signal<{ value: string; label: string }[]>([]);

  ngOnInit(): void {
    this.loadLookupData();
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const id = params.get('id');
        this.editingId.set(id);
        if (id) {
          this.loadPropertyForEdit(id);
        }
      });
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (
          evt.entityType === 'PropertyType' ||
          evt.entityType === 'PropertyCategory' ||
          evt.entityType === 'Location' ||
          evt.entityType === 'SafetyBox'
        ) {
          this.loadLookupData();
        }
      });
  }

  private loadPropertyForEdit(id: string): void {
    this.propertiesService.getById(id).subscribe({
      next: (res: any) => {
        const p = res?.data;
        if (!p) {
          this.showNotification('Property not found.', 'error');
          return;
        }
        const purchaseDate = p.purchaseDate ? String(p.purchaseDate).split('T')[0] : '';
        const unitPrice = Number(p.unitPrice ?? 0);
        const quantity = Number(p.quantity ?? 1);
        this.formData.update((d) => ({
          ...d,
          tagNumber: p.tagNumber || '',
          propertyName: p.name || '',
          serialNumber: p.serialNumber || '',
          description: p.description || '',
          qrCode: p.qrCode || '',
          propertyType: p.propertyTypeId ? String(p.propertyTypeId) : '',
          category: p.propertyCategoryId ? String(p.propertyCategoryId) : '',
          unitPrice,
          quantity,
          totalValue: Number(p.totalValue ?? unitPrice * quantity),
          purchaseDate,
          location: p.locationId ? String(p.locationId) : '',
          safetyBox: p.safetyBoxId ? String(p.safetyBoxId) : '',
          shelf: p.shelfNumber != null ? String(p.shelfNumber) : '',
        }));
        if (p.locationType) {
          this.selectedLocationType.set(String(p.locationType));
        } else if (p.locationId) {
          const matchedLoc = this.locations().find((l) => l.value === String(p.locationId));
          if (matchedLoc?.locationType) {
            this.selectedLocationType.set(matchedLoc.locationType);
          }
        }
        if (p.qrCode) {
          void this.refreshQrPreview(p.qrCode);
        } else if (p.tagNumber) {
          void this.generateSystemQr();
        }
        if (p.safetyBoxId) {
          this.onSafetyBoxChange();
        }
      },
      error: () => {
        this.showNotification('Failed to load property details.', 'error');
      }
    });
  }

  private loadLookupData(): void {
    this.propertyTypesService.getAll().subscribe({
      next: (res: any) => {
        const list = Array.isArray(res?.data) ? res.data : (res?.data?.items || []);
        this.propertyTypes.set(list.map((t: any) => ({
          value: String(t.id),
          label: t.name || 'Type',
          icon: '🏷️'
        })));
      }
    });

    this.propertyCategoriesService.getAll().subscribe({
      next: (res: any) => {
        const list = Array.isArray(res?.data) ? res.data : (res?.data?.items || []);
        this.categories.set(list.map((c: any) => ({
          value: String(c.id),
          label: c.name || 'Category'
        })));
      }
    });

    forkJoin({
      locs: this.locationsService.getAll().pipe(catchError(() => of({ data: [] }))),
      details: this.locationsService.getAllDetails().pipe(catchError(() => of({ data: [] as LocationDetailMetadataDto[] }))),
    }).subscribe({
      next: ({ locs, details }: any) => {
        const detMap = new Map<string, LocationDetailMetadataDto>();
        for (const d of (details?.data ?? [])) {
          if (d?.locationId) detMap.set(String(d.locationId).toLowerCase(), d);
        }
        const list = Array.isArray(locs?.data) ? locs.data : (locs?.data?.items || []);
        const mapped = list.map((l: any) => {
          const det = detMap.get(String(l.id).toLowerCase());
          return {
            value: String(l.id),
            label: l.name || 'Location',
            locationType: String(l.locationType || 'Department'),
            isActive: l.isActive !== false,
            latitude: det?.latitude,
            longitude: det?.longitude,
            city: det?.city,
          };
        });
        this.locations.set(mapped);
        const currentLocId = this.formData().location;
        if (currentLocId && !this.selectedLocationType()) {
          const matched = mapped.find((l: any) => l.value === currentLocId);
          if (matched?.locationType) {
            this.selectedLocationType.set(matched.locationType);
          }
        }
      }
    });

    this.safetyBoxesService.getAll().subscribe({
      next: (res: any) => {
        const list = Array.isArray(res?.data) ? res.data : (res?.data?.items || []);
        this.safetyBoxes.set([
          ...list.map((b: any) => ({
            value: String(b.id),
            label: `${b.boxNumber || 'Box'} (${b.locationName || 'Location'})`,
            locationId: String(b.locationId || ''),
            totalShelves: Number(b.totalShelves || 5)
          })),
          { value: 'none', label: 'None' }
        ]);
        const currentBox = this.formData().safetyBox;
        if (currentBox && currentBox !== 'none') {
          this.onSafetyBoxChange();
        }
      }
    });
  }

  onLocationTypeChange(type: string): void {
    this.selectedLocationType.set(type);
    const currentLocId = this.formData().location;
    const currentLoc = this.locations().find((l) => l.value === currentLocId);
    if (type && currentLoc && currentLoc.locationType !== type) {
      this.formData.update((d) => ({ ...d, location: '', safetyBox: '', shelf: '' }));
      this.shelves.set([]);
    } else if (type && !currentLocId) {
      const matching = this.filteredLocations();
      if (matching.length === 1) {
        this.onLocationChange(matching[0].value);
      }
    }
  }

  onLocationChange(locationId: string): void {
    const loc = this.locations().find((l) => l.value === locationId);
    if (loc?.locationType && !this.selectedLocationType()) {
      this.selectedLocationType.set(loc.locationType);
    }
    const currentBoxId = this.formData().safetyBox;
    const currentBox = this.safetyBoxes().find((b) => b.value === currentBoxId);
    const keepBox = !currentBoxId || currentBoxId === 'none' || currentBox?.locationId === locationId;
    this.formData.update((d) => ({
      ...d,
      location: locationId,
      safetyBox: keepBox ? d.safetyBox : '',
      shelf: keepBox ? d.shelf : '',
    }));
    if (!keepBox) {
      this.shelves.set([]);
    }
  }

  onMapLocationPicked(picked: MapPickedLocation): void {
    this.mapLat.set(picked.latitude);
    this.mapLng.set(picked.longitude);
    this.lastPinnedMapLocation.set(picked);
    const candidates = this.locations().map((l) => ({
      id: l.value,
      name: l.label,
      latitude: l.latitude,
      longitude: l.longitude,
      city: l.city,
    }));
    const matchedId = findBestMatchingLocationId(picked, candidates);
    if (matchedId) {
      const matched = this.locations().find((l) => l.value === matchedId);
      if (matched?.locationType) {
        this.selectedLocationType.set(matched.locationType);
      }
      this.onLocationChange(matchedId);
      this.showNotification(`Matched registered location: "${matched?.label || ''}"`, 'success');
    }
  }

  createAndSelectPinnedLocation(): void {
    const picked = this.lastPinnedMapLocation();
    if (!picked || this.creatingPinnedLocation()) return;
    const name = formatPinnedLocationLabel(picked);
    const locType = this.selectedLocationType() || 'Department';
    this.creatingPinnedLocation.set(true);
    this.locationsService.create({ name, locationType: locType, isActive: true }).subscribe({
      next: (res) => {
        const newId = String(res?.data ?? '');
        const finish = () => {
          this.creatingPinnedLocation.set(false);
          if (newId) {
            this.locations.update((list) => [
              ...list,
              {
                value: newId,
                label: name,
                locationType: locType,
                isActive: true,
                latitude: picked.latitude,
                longitude: picked.longitude,
                city: picked.city,
              },
            ]);
            this.selectedLocationType.set(locType);
            this.onLocationChange(newId);
            this.showMapPicker.set(false);
            this.signalRService.notifyLocalChange('Location', 'created', newId);
            this.showNotification(`Created & selected "${name}".`, 'success');
          }
        };
        if (newId) {
          this.locationsService.saveDetails(newId, {
            locationId: newId,
            addressLine1: picked.addressLine1 || '',
            city: picked.city || '',
            zipCode: picked.zipCode || '',
            latitude: picked.latitude,
            longitude: picked.longitude,
            allowStorage: true,
          }).subscribe({ next: finish, error: finish });
        } else {
          finish();
        }
      },
      error: () => {
        this.creatingPinnedLocation.set(false);
        this.showNotification('Could not register pinned location.', 'error');
      },
    });
  }

  onSafetyBoxChange(): void {
    const selectedId = this.formData().safetyBox;
    const box = this.safetyBoxes().find(b => b.value === selectedId);
    if (box && box.totalShelves) {
      this.shelves.set(Array.from({ length: box.totalShelves }, (_, i) => ({
        value: String(i + 1),
        label: `Shelf ${i + 1}`
      })));
    } else {
      this.shelves.set([]);
    }
  }

  employees = [
    { value: 'john-doe', label: 'John Doe (IT Manager)' },
    { value: 'sarah-smith', label: 'Sarah Smith (Store Officer)' },
    { value: 'unassigned', label: 'Unassigned' }
  ];

  maintenanceSchedules = [
    { value: '3-months', label: 'Every 3 months' },
    { value: '6-months', label: 'Every 6 months' },
    { value: '12-months', label: 'Every 12 months' },
    { value: '24-months', label: 'Every 24 months' }
  ];

  stepIcons = ['bi-info-circle', 'bi-currency-dollar', 'bi-geo-alt', 'bi-shield-check'];

  stepLabels = ['Basic Info', 'Financial', 'Location', 'Additional'];

  uploadedFiles = signal<{ name: string; size: number; type: string }[]>([]);
  notification = signal<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  showCancelConfirm = signal(false);
  showSuccessModal = signal(false);

  totalValue = signal(0);

  nextStep(): void {
    if (this.currentStep() < this.totalSteps) {
      this.currentStep.update(s => s + 1);
    }
  }

  previousStep(): void {
    if (this.currentStep() > 1) {
      this.currentStep.update(s => s - 1);
    }
  }

  goToStep(step: number): void {
    if (step >= 1 && step <= this.totalSteps) {
      this.currentStep.set(step);
    }
  }

  calculateTotalValue(): void {
    const data = this.formData();
    this.formData.update(d => ({ ...d, totalValue: d.unitPrice * d.quantity }));
  }

  generateTagNumber(): void {
    const tag = 'TAG-' + Date.now().toString(36).toUpperCase();
    this.formData.update(d => ({ ...d, tagNumber: tag }));
  }

  openQrScanner(): void {
    this.showQrScanner.set(true);
  }

  onQrScanned(code: string): void {
    this.showQrScanner.set(false);
    const cleaned = (code || '').trim();
    if (!cleaned) return;

    const decoded = this.qrCodeService.decodePayload(cleaned);
    this.decodedQr.set(decoded);

    this.formData.update(d => ({
      ...d,
      qrCode: cleaned,
      tagNumber: d.tagNumber?.trim() ? d.tagNumber : (decoded.tagNumber || d.tagNumber),
      propertyName: d.propertyName?.trim() ? d.propertyName : (decoded.name || d.propertyName),
      serialNumber: d.serialNumber?.trim() ? d.serialNumber : (decoded.serialNumber || d.serialNumber),
      modelNumber: d.modelNumber?.trim() ? d.modelNumber : (decoded.modelNumber || d.modelNumber),
      description: d.description?.trim() ? d.description : (decoded.description || d.description),
      unitPrice: d.unitPrice > 0 ? d.unitPrice : (decoded.unitPrice ?? d.unitPrice),
      totalValue: (d.unitPrice > 0 ? d.unitPrice : (decoded.unitPrice ?? d.unitPrice)) * (d.quantity || 1),
    }));

    void this.refreshQrPreview(cleaned);
    const filledCount = decoded.fields.length;
    this.showNotification(
      filledCount > 1
        ? `Decoded ${decoded.format} company QR and auto-filled asset fields!`
        : `Decoded ${decoded.format} code: ${cleaned}`,
      'success'
    );
  }

  async generateSystemQr(): Promise<void> {
    const d = this.formData();
    const tag = d.tagNumber?.trim() || ('TAG-' + Date.now().toString(36).toUpperCase());
    if (!d.tagNumber?.trim()) {
      this.formData.update(curr => ({ ...curr, tagNumber: tag }));
    }
    const generated = `PAS-PROP:${tag}:${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    this.formData.update(curr => ({ ...curr, qrCode: generated }));
    await this.refreshQrPreview(generated);
  }

  async refreshQrPreview(payload?: string): Promise<void> {
    const code = (payload ?? this.formData().qrCode)?.trim();
    if (!code) {
      this.qrPreviewUrl.set(null);
      this.decodedQr.set(null);
      return;
    }
    this.decodedQr.set(this.qrCodeService.decodePayload(code));
    const url = await this.qrCodeService.toDataUrl(code, 160);
    this.qrPreviewUrl.set(url);
  }

  async downloadPropertyQr(): Promise<void> {
    const code = this.formData().qrCode?.trim();
    if (!code) return;
    const productName = this.formData().propertyName?.trim() || this.formData().tagNumber?.trim() || 'property';
    await this.qrCodeService.download(code, productName);
  }

  handleFileUpload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = input.files;
    if (files) {
      const newFiles = Array.from(files).map(file => ({
        name: file.name,
        size: file.size,
        type: file.type
      }));
      this.uploadedFiles.update(f => [...f, ...newFiles]);
    }
  }

  removeFile(index: number): void {
    this.uploadedFiles.update(f => f.filter((_, i) => i !== index));
  }

  showNotification(message: string, type: 'success' | 'error' | 'info'): void {
    this.notification.set({ message, type });
    setTimeout(() => this.notification.set(null), 3500);
  }

  saveAsDraft(): void {
    this.showNotification('Property saved as draft!', 'success');
  }

  submitForm(): void {
    const d = this.formData();
    const missing: string[] = [];
    if (!d.tagNumber?.trim()) missing.push('Tag Number (Step 1)');
    if (!d.propertyName?.trim()) missing.push('Property Name (Step 1)');
    if (!d.serialNumber?.trim()) missing.push('Serial Number (Step 1)');
    if (!d.propertyType) missing.push('Property Type (Step 1)');
    if (!d.location) missing.push('Location (Step 3)');

    if (missing.length > 0) {
      if (!d.tagNumber?.trim() || !d.propertyName?.trim() || !d.serialNumber?.trim() || !d.propertyType) {
        this.currentStep.set(1);
      } else if (!d.location) {
        this.currentStep.set(3);
      }
      this.showNotification(`Missing required field(s): ${missing.join(', ')}`, 'error');
      return;
    }

    // Auto-generate system QR code if company QR code was not scanned/entered
    let finalQrCode = d.qrCode?.trim() || '';
    if (!finalQrCode) {
      finalQrCode = `PAS-PROP:${d.tagNumber.trim()}:${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      this.formData.update(curr => ({ ...curr, qrCode: finalQrCode }));
      void this.refreshQrPreview(finalQrCode);
    }

    const payload: Record<string, unknown> = {
      tagNumber: d.tagNumber.trim(),
      name: d.propertyName.trim(),
      serialNumber: d.serialNumber.trim(),
      propertyTypeId: d.propertyType,
      propertyCategoryId: d.category || null,
      unitPrice: Number(d.unitPrice) || 0,
      quantity: Math.max(1, Number(d.quantity) || 1),
      purchaseDate: d.purchaseDate ? new Date(d.purchaseDate).toISOString() : new Date().toISOString(),
      locationId: d.location,
      safetyBoxId: d.safetyBox && d.safetyBox !== 'none' ? d.safetyBox : null,
      shelfNumber: d.safetyBox && d.safetyBox !== 'none' && d.shelf ? Number(d.shelf) : null,
      qrCode: finalQrCode,
    };

    this.isSubmitting.set(true);
    const editId = this.editingId();
    const request$ = editId
      ? this.propertiesService.update(editId, { ...payload, id: editId })
      : this.propertiesService.create(payload);

    request$.subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        if (res.success) {
          this.signalRService.notifyLocalChange('Property', editId ? 'updated' : 'created', editId || String(res.data || ''));
          this.showSuccessModal.set(true);
        } else {
          this.showNotification(res.message || `Failed to ${editId ? 'update' : 'register'} property.`, 'error');
        }
      },
      error: (err) => {
        this.isSubmitting.set(false);
        this.showNotification(err?.error?.message || `Error ${editId ? 'updating' : 'creating'} property. Please verify all fields.`, 'error');
      }
    });
  }

  closeSuccessModal(): void {
    this.showSuccessModal.set(false);
    this.router.navigate([`${this.getRolePrefix()}/properties`]);
  }

  requestCancel(): void {
    this.showCancelConfirm.set(true);
  }

  cancelConfirm(): void {
    this.showCancelConfirm.set(false);
    this.router.navigate([`${this.getRolePrefix()}/properties`]);
  }

  cancelDismiss(): void {
    this.showCancelConfirm.set(false);
  }

  formatCurrency(value: number): string {
    return `ETB ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  getStepClass(step: number): string {
    if (this.currentStep() === step) return 'active';
    if (this.currentStep() > step) return 'completed';
    return '';
  }

  private getRolePrefix(): string {
    const currentUrl = this.router.url;
    if (currentUrl.startsWith('/admin')) return '/admin';
    if (currentUrl.startsWith('/storekeeper')) return '/storekeeper';
    if (currentUrl.startsWith('/manager')) return '/manager';
    if (currentUrl.startsWith('/compliance-officer')) return '/compliance-officer';
    if (currentUrl.startsWith('/employee')) return '/employee';
    
    // Fallback to admin if no role detected
    return '/admin';
  }
}
