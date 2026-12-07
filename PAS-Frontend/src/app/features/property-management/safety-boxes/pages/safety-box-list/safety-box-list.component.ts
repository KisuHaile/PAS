import { Component, DestroyRef, signal, computed, inject, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { SafetyBoxesService, SafetyBoxDto } from '../../../../../core/services/safety-boxes.service';
import { LocationsService, LocationDetailMetadataDto } from '../../../../../core/services/locations.service';
import { SignalRService } from '../../../../../core/services/signalr.service';
import { LocationMapPickerComponent, MapPickedLocation } from '../../../../../shared/components/location-map-picker/location-map-picker.component';
import { findBestMatchingLocationId, formatPinnedLocationLabel } from '../../../../../core/utils/location-map.util';

interface SafetyBox {
  id: string;
  boxNumber: string;
  locationId: string;
  location: string;
  totalShelves: number;
  occupiedShelves: number;
  propertiesCount: number;
  status: 'Empty' | 'Low' | 'Moderate' | 'High' | 'Full';
  description: string;
  keyCardRequired: boolean;
  biometricAccess: boolean;
  cctvMonitored: boolean;
  access247: boolean;
  accessCode: string;
  createdAt: string;
}

interface LocationOption {
  id: string;
  name: string;
  latitude?: string;
  longitude?: string;
  city?: string;
}

type ModalMode = 'add-edit' | 'detail' | 'delete' | null;

@Component({
  selector: 'app-safety-box-list',
  standalone: true,
  imports: [CommonModule, FormsModule, LocationMapPickerComponent],
  templateUrl: './safety-box-list.component.html',
  styleUrls: ['./safety-box-list.component.scss']
})
export class SafetyBoxListComponent {
  private readonly safetyBoxesApi = inject(SafetyBoxesService);
  private readonly locationsApi = inject(LocationsService);
  private readonly signalRService = inject(SignalRService);
  private readonly destroyRef = inject(DestroyRef);

  searchTerm = signal('');
  locationFilter = signal('All');
  viewMode = signal<'grid' | 'list'>('grid');
  page = signal(1);
  pageSize = 10;
  isLoading = signal(false);
  loadError = signal<string | null>(null);
  notification = signal<{ type: string; message: string } | null>(null);
  showModal = signal(false);
  modalMode = signal<ModalMode>(null);
  selectedBox = signal<SafetyBox | null>(null);
  boxToDelete = signal<SafetyBox | null>(null);

  locationOptions = signal<string[]>(['All']);
  availableLocations = signal<LocationOption[]>([]);
  showMapPicker = signal(false);
  mapLat = signal('');
  mapLng = signal('');
  lastPinnedMapLocation = signal<MapPickedLocation | null>(null);
  creatingPinnedLocation = signal(false);

  modalForm = {
    boxNumber: '',
    location: '',
    totalShelves: 12,
    description: '',
    keyCardRequired: true,
    biometricAccess: false,
    cctvMonitored: true,
    access247: true,
    accessCode: '',
  };

  formErrors = signal<Record<string, string>>({});

  safetyBoxes = signal<SafetyBox[]>([]);

  statusDistribution = computed(() => {
    const boxes = this.safetyBoxes();
    const empty = boxes.filter(b => b.status === 'Empty').length;
    const low = boxes.filter(b => b.status === 'Low').length;
    const moderate = boxes.filter(b => b.status === 'Moderate').length;
    const high = boxes.filter(b => b.status === 'High').length;
    const full = boxes.filter(b => b.status === 'Full').length;
    const total = boxes.length || 1;
    return { empty, low, moderate, high, full, total };
  });

  totalBoxes = computed(() => this.safetyBoxes().length);
  totalShelves = computed(() => this.safetyBoxes().reduce((s, b) => s + b.totalShelves, 0));
  occupiedShelves = computed(() => this.safetyBoxes().reduce((s, b) => s + b.occupiedShelves, 0));
  avgOccupancy = computed(() => {
    const boxes = this.safetyBoxes();
    if (boxes.length === 0) return 0;
    const pcts = boxes.map(b => b.totalShelves > 0 ? (b.occupiedShelves / b.totalShelves) * 100 : 0);
    return Math.round(pcts.reduce((s, p) => s + p, 0) / boxes.length);
  });
  secureBoxes = computed(() =>
    this.safetyBoxes().filter(b => b.keyCardRequired || b.biometricAccess || b.cctvMonitored || b.access247).length
  );

  filteredBoxes = computed(() => {
    const search = this.searchTerm().toLowerCase();
    const loc = this.locationFilter();
    return this.safetyBoxes().filter(b => {
      const matchesSearch = !search ||
        b.boxNumber.toLowerCase().includes(search) ||
        b.location.toLowerCase().includes(search);
      const matchesLocation = loc === 'All' || b.location === loc;
      return matchesSearch && matchesLocation;
    });
  });

  totalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredBoxes().length / this.pageSize))
  );

  pagedBoxes = computed(() => {
    const start = (this.page() - 1) * this.pageSize;
    return this.filteredBoxes().slice(start, start + this.pageSize);
  });

  constructor() {
    effect(() => {
      if (this.notification()) {
        setTimeout(() => this.notification.set(null), 4000);
      }
    });
    this.loadData();
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (evt.entityType === 'SafetyBox' || evt.entityType === 'Property' || evt.entityType === 'Location') {
          this.loadData();
        }
      });
  }

  loadData(): void {
    this.isLoading.set(true);
    this.loadError.set(null);

    forkJoin({
      locs: this.locationsApi.getAll().pipe(catchError(() => of({ data: [] }))),
      details: this.locationsApi.getAllDetails().pipe(catchError(() => of({ data: [] as LocationDetailMetadataDto[] }))),
    }).subscribe({
      next: ({ locs, details }: any) => {
        const detMap = new Map<string, LocationDetailMetadataDto>();
        for (const d of (details?.data ?? [])) {
          if (d?.locationId) detMap.set(String(d.locationId).toLowerCase(), d);
        }
        const list = Array.isArray(locs?.data) ? locs.data : (locs?.data?.items || []);
        const activeLocs: LocationOption[] = list
          .filter((l: any) => l?.id && l?.name && l?.isActive !== false)
          .map((l: any) => {
            const det = detMap.get(String(l.id).toLowerCase());
            return {
              id: String(l.id),
              name: String(l.name),
              latitude: det?.latitude,
              longitude: det?.longitude,
              city: det?.city,
            };
          });
        this.availableLocations.set(activeLocs);
        const names: string[] = Array.from(new Set(list.map((l: any) => l.name).filter(Boolean)));
        this.locationOptions.set(['All', ...names]);
      },
      error: () => {}
    });

    this.safetyBoxesApi.getAll().subscribe({
      next: (response) => {
        if (response.success) {
          const list = Array.isArray(response.data) ? response.data : [];
          const boxes: SafetyBox[] = list.map((dto: SafetyBoxDto) => {
            const totalShelves = Number(dto.totalShelves) || 0;
            const occupiedShelves = Number(dto.occupiedShelves) || 0;
            return {
              id: dto.id,
              boxNumber: dto.boxNumber || '',
              locationId: dto.locationId,
              location: dto.locationName || '',
              totalShelves,
              occupiedShelves,
              propertiesCount: Number(dto.propertiesCount) || 0,
              status: this.calcStatus(occupiedShelves, totalShelves),
              description: dto.description || '',
              keyCardRequired: Boolean(dto.keyCardRequired),
              biometricAccess: Boolean(dto.biometricAccess),
              cctvMonitored: Boolean(dto.cctvMonitored),
              access247: Boolean(dto.access247),
              accessCode: dto.accessCode || '',
              createdAt: new Date().toISOString(),
            };
          });
          this.safetyBoxes.set(boxes);
          this.page.set(1);
        } else {
          this.safetyBoxes.set([]);
          this.loadError.set(response.message || 'Failed to load safety boxes.');
        }
        this.isLoading.set(false);
      },
      error: (error: unknown) => {
        console.error('Error loading safety boxes:', error);
        let msg = 'Failed to reach the server.';
        if (error instanceof HttpErrorResponse) {
          msg = error.status === 0 ? 'Cannot reach the API (network).' : `HTTP ${error.status}.`;
        }
        this.loadError.set(msg);
        this.safetyBoxes.set([]);
        this.isLoading.set(false);
      },
    });
  }

  private calcStatus(count: number, capacity: number): SafetyBox['status'] {
    if (count === 0) return 'Empty';
    const pct = (count / capacity) * 100;
    if (pct <= 30) return 'Low';
    if (pct <= 60) return 'Moderate';
    if (pct <= 80) return 'High';
    return 'Full';
  }

  onSearchInput(value: string): void {
    this.searchTerm.set(value);
    this.page.set(1);
  }

  onLocationFilterChange(value: string): void {
    this.locationFilter.set(value);
    this.page.set(1);
  }

  clearFilters(): void {
    this.searchTerm.set('');
    this.locationFilter.set('All');
    this.page.set(1);
  }

  setViewMode(mode: 'grid' | 'list'): void {
    this.viewMode.set(mode);
  }

  goToPage(p: number): void {
    if (p >= 1 && p <= this.totalPages()) {
      this.page.set(p);
    }
  }

  openAddModal(): void {
    this.loadData();
    this.selectedBox.set(null);
    this.showMapPicker.set(false);
    this.lastPinnedMapLocation.set(null);
    this.modalForm = {
      boxNumber: 'SB-' + String(this.safetyBoxes().length + 1).padStart(3, '0'),
      location: '',
      totalShelves: 12,
      description: '',
      keyCardRequired: true,
      biometricAccess: false,
      cctvMonitored: true,
      access247: true,
      accessCode: '',
    };
    this.formErrors.set({});
    this.modalMode.set('add-edit');
    this.showModal.set(true);
  }

  openEditModal(box: SafetyBox): void {
    this.selectedBox.set(box);
    this.showMapPicker.set(false);
    this.lastPinnedMapLocation.set(null);
    this.modalForm = {
      boxNumber: box.boxNumber,
      location: box.locationId || box.location,
      totalShelves: box.totalShelves,
      description: box.description,
      keyCardRequired: box.keyCardRequired,
      biometricAccess: box.biometricAccess,
      cctvMonitored: box.cctvMonitored,
      access247: box.access247,
      accessCode: box.accessCode,
    };
    this.formErrors.set({});
    this.modalMode.set('add-edit');
    this.showModal.set(true);
  }

  onMapLocationPicked(picked: MapPickedLocation): void {
    this.mapLat.set(picked.latitude);
    this.mapLng.set(picked.longitude);
    this.lastPinnedMapLocation.set(picked);
    const matchedId = findBestMatchingLocationId(picked, this.availableLocations());
    if (matchedId) {
      this.modalForm.location = matchedId;
      const locName = this.availableLocations().find((l) => l.id === matchedId)?.name || '';
      this.notification.set({ type: 'success', message: `Matched existing location: "${locName}"` });
    }
  }

  createAndSelectPinnedLocation(): void {
    const picked = this.lastPinnedMapLocation();
    if (!picked || this.creatingPinnedLocation()) return;
    const name = formatPinnedLocationLabel(picked);
    this.creatingPinnedLocation.set(true);
    this.locationsApi.create({ name, locationType: 'Room', isActive: true }).subscribe({
      next: (res) => {
        const newId = String(res?.data ?? '');
        const finish = () => {
          this.creatingPinnedLocation.set(false);
          if (newId) {
            this.availableLocations.update((list) => [
              ...list,
              { id: newId, name, latitude: picked.latitude, longitude: picked.longitude, city: picked.city },
            ]);
            this.modalForm.location = newId;
            this.showMapPicker.set(false);
            this.signalRService.notifyLocalChange('Location', 'created', newId);
            this.notification.set({ type: 'success', message: `Created & selected "${name}".` });
          }
        };
        if (newId) {
          this.locationsApi.saveDetails(newId, {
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
        this.notification.set({ type: 'error', message: 'Could not register pinned location.' });
      },
    });
  }

  openDetailModal(box: SafetyBox): void {
    this.selectedBox.set(box);
    this.modalMode.set('detail');
    this.showModal.set(true);
  }

  openDeleteModal(box: SafetyBox): void {
    this.boxToDelete.set(box);
    this.modalMode.set('delete');
    this.showModal.set(true);
  }

  closeModal(): void {
    this.showModal.set(false);
    this.modalMode.set(null);
    this.selectedBox.set(null);
    this.boxToDelete.set(null);
    this.formErrors.set({});
  }

  validateForm(): boolean {
    const errors: Record<string, string> = {};
    if (!this.modalForm.boxNumber.trim()) errors['boxNumber'] = 'Box number is required';
    if (!this.modalForm.location) errors['location'] = 'Location is required';
    if (this.modalForm.totalShelves < 1) errors['totalShelves'] = 'Must have at least 1 shelf';
    this.formErrors.set(errors);
    return Object.keys(errors).length === 0;
  }

  saveBox(): void {
    if (!this.validateForm()) return;
    const data = this.modalForm;
    const editing = this.selectedBox();

    const matched = this.availableLocations().find(l =>
      l.id === data.location || l.name.toLowerCase() === (data.location || '').toLowerCase()
    );
    const resolvedLocationId = matched ? matched.id : (editing?.locationId || data.location);

    if (!resolvedLocationId) {
      this.notification.set({ type: 'error', message: 'Please select an active Location.' });
      return;
    }

    const securityPayload = {
      boxNumber: data.boxNumber.trim(),
      totalShelves: Number(data.totalShelves) || 12,
      locationId: resolvedLocationId,
      description: data.description.trim() || undefined,
      keyCardRequired: !!data.keyCardRequired,
      biometricAccess: !!data.biometricAccess,
      cctvMonitored: !!data.cctvMonitored,
      access247: !!data.access247,
      accessCode: data.accessCode.trim() || undefined,
    };

    if (editing) {
      this.safetyBoxesApi.update({
        id: editing.id,
        ...securityPayload,
      }).subscribe({
        next: (res) => {
          if (res.success) {
            this.signalRService.notifyLocalChange('SafetyBox', 'updated', editing.id);
            this.loadData();
            this.notification.set({ type: 'success', message: `Safety box "${data.boxNumber}" updated.` });
            this.closeModal();
          } else {
            this.notification.set({ type: 'error', message: res.message || 'Failed to update safety box.' });
          }
        },
        error: () => this.notification.set({ type: 'error', message: 'Error updating safety box.' })
      });
    } else {
      this.safetyBoxesApi.create(securityPayload).subscribe({
        next: (res) => {
          if (res.success) {
            this.signalRService.notifyLocalChange('SafetyBox', 'created', String(res.data || ''));
            this.loadData();
            this.notification.set({ type: 'success', message: `Safety box "${data.boxNumber}" created.` });
            this.closeModal();
          } else {
            this.notification.set({ type: 'error', message: res.message || 'Failed to create safety box.' });
          }
        },
        error: () => this.notification.set({ type: 'error', message: 'Error creating safety box.' })
      });
    }
  }

  confirmDelete(): void {
    const box = this.boxToDelete();
    if (!box) return;
    this.safetyBoxesApi.delete(box.id).subscribe({
      next: () => {
        this.safetyBoxes.update(boxes => boxes.filter(b => b.id !== box.id));
        this.signalRService.notifyLocalChange('SafetyBox', 'deleted', box.id);
        this.notification.set({ type: 'success', message: `Safety box "${box.boxNumber}" deleted.` });
        this.closeModal();
        this.page.set(1);
      },
      error: () => {
        this.notification.set({ type: 'error', message: `Failed to delete "${box.boxNumber}".` });
        this.closeModal();
      }
    });
  }

  exportCSV(): void {
    const boxes = this.filteredBoxes();
    const header = 'Box Number,Location,Total Shelves,Occupied,Status,Description,Key Card,Biometric,CCTV,24/7,Access Code';
    const rows = boxes.map(b =>
      `"${b.boxNumber}","${b.location}",${b.totalShelves},${b.occupiedShelves},"${b.status}","${b.description}",${b.keyCardRequired},${b.biometricAccess},${b.cctvMonitored},${b.access247},"${b.accessCode}"`
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `safety-boxes_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.notification.set({ type: 'success', message: `Exported ${boxes.length} safety boxes to CSV.` });
  }

  getOccupancyPct(box: SafetyBox): number {
    return box.totalShelves > 0 ? Math.round((box.occupiedShelves / box.totalShelves) * 100) : 0;
  }

  getOccupancyColor(pct: number): string {
    if (pct === 0) return '#6b7280';
    if (pct <= 30) return '#10b981';
    if (pct <= 60) return '#f59e0b';
    if (pct <= 80) return '#f97316';
    return '#ef4444';
  }

  getStatusIcon(status: string): string {
    const icons: Record<string, string> = {
      Empty: 'bi-box-seam',
      Low: 'bi-emoji-smile',
      Moderate: 'bi-exclamation-triangle',
      High: 'bi-exclamation-diamond',
      Full: 'bi-x-octagon',
    };
    return icons[status] || 'bi-question-circle';
  }

  getStatusBadgeClass(status: string): string {
    const classes: Record<string, string> = {
      Empty: 'badge-gray',
      Low: 'badge-green',
      Moderate: 'badge-yellow',
      High: 'badge-orange',
      Full: 'badge-red',
    };
    return classes[status] || 'badge-gray';
  }

  formatNumber(value: number): string {
    return value.toLocaleString();
  }

  formatDate(iso: string): string {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return iso;
    }
  }

  isEditing(): boolean {
    return this.selectedBox() !== null;
  }

  fieldError(field: string): string {
    return this.formErrors()[field] || '';
  }

  notificationIcon(type: string): string {
    const icons: Record<string, string> = {
      success: 'bi-check-circle-fill',
      warning: 'bi-exclamation-triangle-fill',
      error: 'bi-x-circle-fill',
      info: 'bi-info-circle-fill',
    };
    return icons[type] || 'bi-info-circle-fill';
  }

  statusPct(key: 'empty' | 'low' | 'moderate' | 'high' | 'full'): number {
    const d = this.statusDistribution();
    const map: Record<string, number> = { empty: d.empty, low: d.low, moderate: d.moderate, high: d.high, full: d.full };
    return Math.round((map[key] / d.total) * 100);
  }

  occupiedPct = computed(() => {
    const t = this.totalShelves();
    return t > 0 ? Math.round((this.occupiedShelves() / t) * 100) : 0;
  });

  securePct = computed(() => {
    const t = this.totalBoxes();
    return t > 0 ? Math.round((this.secureBoxes() / t) * 100) : 0;
  });

  fullHighPct = computed(() => {
    const d = this.statusDistribution();
    return d.total > 0 ? Math.round(((d.full + d.high) / d.total) * 100) : 0;
  });

  donutData = computed(() => {
    const d = this.statusDistribution();
    const entries = [
      { label: 'Empty', value: d.empty, color: '#6b7280' },
      { label: 'Low', value: d.low, color: '#10b981' },
      { label: 'Moderate', value: d.moderate, color: '#f59e0b' },
      { label: 'High', value: d.high, color: '#f97316' },
      { label: 'Full', value: d.full, color: '#ef4444' },
    ];
    const circumference = 2 * Math.PI * 50;
    let cum = 0;
    return entries.map(e => {
      const pct = e.value / d.total;
      const offset = cum;
      cum += pct * circumference;
      return { ...e, pct: Math.round(pct * 100), offset, circumference };
    });
  });

  readonly circumference = 2 * Math.PI * 50;

  getDonutOffset(index: number): number {
    return this.donutData()[index]?.offset ?? 0;
  }

  securityData = computed(() => {
    const boxes = this.safetyBoxes();
    return [
      { label: 'Key Card', value: boxes.filter(b => b.keyCardRequired).length, color: '#6366f1', total: boxes.length },
      { label: 'Biometric', value: boxes.filter(b => b.biometricAccess).length, color: '#8b5cf6', total: boxes.length },
      { label: 'CCTV', value: boxes.filter(b => b.cctvMonitored).length, color: '#059669', total: boxes.length },
      { label: '24/7 Access', value: boxes.filter(b => b.access247).length, color: '#0891b2', total: boxes.length },
    ];
  });

  filterByStatus(status: string | null): void {
    this.searchTerm.set('');
    this.locationFilter.set('All');
    this.page.set(1);
  }

  hasActiveFilters(): boolean {
    return this.searchTerm() !== '' || this.locationFilter() !== 'All';
  }
}
