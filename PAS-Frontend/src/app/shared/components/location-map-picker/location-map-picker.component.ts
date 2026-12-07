import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  PLATFORM_ID,
  SimpleChanges,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';

export interface MapPickedLocation {
  latitude: string;
  longitude: string;
  addressLine1?: string;
  city?: string;
  zipCode?: string;
  displayName?: string;
}

interface SearchResultItem {
  displayName: string;
  lat: number;
  lng: number;
  addressLine1?: string;
  city?: string;
  zipCode?: string;
}

const PRESET_CITIES: SearchResultItem[] = [
  { displayName: 'Addis Ababa (City Center), Ethiopia', lat: 9.032, lng: 38.7469, city: 'Addis Ababa', addressLine1: 'Churchill Avenue, Addis Ababa', zipCode: '1000' },
  { displayName: 'Bole District, Addis Ababa, Ethiopia', lat: 8.9806, lng: 38.7578, city: 'Addis Ababa', addressLine1: 'Bole Road, Addis Ababa', zipCode: '1000' },
  { displayName: 'Adama (Nazreth), Oromia, Ethiopia', lat: 8.54, lng: 39.27, city: 'Adama', addressLine1: 'Adama City Center', zipCode: '1250' },
  { displayName: 'Bahir Dar, Amhara, Ethiopia', lat: 11.585, lng: 37.39, city: 'Bahir Dar', addressLine1: 'Bahir Dar Main Road', zipCode: '6000' },
  { displayName: 'Dire Dawa, Ethiopia', lat: 9.6, lng: 41.85, city: 'Dire Dawa', addressLine1: 'Dire Dawa Center', zipCode: '3000' },
  { displayName: 'Hawassa, Sidama, Ethiopia', lat: 7.0621, lng: 38.4763, city: 'Hawassa', addressLine1: 'Hawassa Boulevard', zipCode: '1500' },
  { displayName: 'Mekelle, Tigray, Ethiopia', lat: 13.4967, lng: 39.4753, city: 'Mekelle', addressLine1: 'Mekelle Center', zipCode: '7000' },
];

@Component({
  selector: 'app-location-map-picker',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="map-picker-wrapper">
      @if (!readonly) {
        <div class="map-search-bar">
          <div class="map-search-input-wrap">
            <i class="bi bi-search"></i>
            <input
              type="text"
              placeholder="Search place, city, or street on map (e.g. Bole Addis Ababa)..."
              [ngModel]="searchQuery()"
              (ngModelChange)="searchQuery.set($event)"
              (keydown.enter)="$event.preventDefault(); searchPlace()"
            />
          </div>
          <button type="button" class="map-btn primary" (click)="searchPlace()" [disabled]="searching()">
            <i class="bi bi-search"></i> {{ searching() ? 'Searching...' : 'Locate' }}
          </button>
          <button type="button" class="map-btn secondary" (click)="locateMe()" title="Use current device GPS">
            <i class="bi bi-crosshair"></i> My GPS
          </button>
        </div>

        @if (searchResults().length > 0) {
          <div class="map-search-results">
            @for (r of searchResults(); track r.lat + '_' + r.lng) {
              <button type="button" class="map-result-item" (click)="selectSearchResult(r)">
                <i class="bi bi-geo-alt-fill"></i>
                <span>{{ r.displayName }}</span>
                <small>{{ r.lat.toFixed(4) }}, {{ r.lng.toFixed(4) }}</small>
              </button>
            }
          </div>
        }
      }

      <div class="map-canvas-box">
        <div #mapContainer class="leaflet-host" [style.height.px]="heightPx"></div>
        @if (!mapReady()) {
          <div class="map-loading-overlay">Loading interactive map...</div>
        }
      </div>

      <div class="map-footer-bar">
        <span class="coord-chip">
          <i class="bi bi-pin-map-fill"></i>
          Pin: {{ currentLat().toFixed(5) }}, {{ currentLng().toFixed(5) }}
        </span>
        @if (!readonly) {
          <span class="map-hint">Click anywhere on the map or drag the marker to pinpoint the location.</span>
        }
      </div>
    </div>
  `,
  styles: [`
    .map-picker-wrapper {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 10px;
      background: #f8fafc;
      margin-bottom: 12px;
    }
    .map-search-bar {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 8px;
    }
    .map-search-input-wrap {
      flex: 1 1 220px;
      position: relative;
      display: flex;
      align-items: center;
    }
    .map-search-input-wrap i {
      position: absolute;
      left: 10px;
      color: #64748b;
      font-size: 13px;
    }
    .map-search-input-wrap input {
      width: 100%;
      padding: 7px 10px 7px 30px;
      border: 1px solid #cbd5e1;
      border-radius: 7px;
      font-size: 13px;
      background: #fff;
    }
    .map-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 7px 12px;
      border-radius: 7px;
      border: 1px solid #cbd5e1;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .map-btn.primary {
      background: #2563eb;
      color: #fff;
      border-color: #2563eb;
    }
    .map-btn.secondary {
      background: #fff;
      color: #334155;
    }
    .map-search-results {
      background: #fff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      margin-bottom: 8px;
      max-height: 150px;
      overflow-y: auto;
    }
    .map-result-item {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 10px;
      border: none;
      border-bottom: 1px solid #f1f5f9;
      background: transparent;
      text-align: left;
      font-size: 12px;
      cursor: pointer;
    }
    .map-result-item:hover {
      background: #eff6ff;
    }
    .map-result-item span {
      flex: 1;
      color: #0f172a;
    }
    .map-result-item small {
      color: #64748b;
      font-family: monospace;
    }
    .map-canvas-box {
      position: relative;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid #cbd5e1;
      background: #e2e8f0;
    }
    .leaflet-host {
      width: 100%;
      z-index: 1;
    }
    .map-loading-overlay {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(241, 245, 249, 0.85);
      color: #475569;
      font-size: 13px;
      z-index: 2;
    }
    .map-footer-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
      font-size: 12px;
    }
    .coord-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 8px;
      border-radius: 999px;
      background: #e0f2fe;
      color: #0369a1;
      font-weight: 600;
      font-family: monospace;
    }
    .map-hint {
      color: #64748b;
    }
  `],
})
export class LocationMapPickerComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('mapContainer') mapContainer?: ElementRef<HTMLDivElement>;

  @Input() latitude = '';
  @Input() longitude = '';
  @Input() readonly = false;
  @Input() heightPx = 250;

  @Output() locationPicked = new EventEmitter<MapPickedLocation>();

  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private L: any = null;
  private map: any = null;
  private marker: any = null;

  searchQuery = signal('');
  searching = signal(false);
  searchResults = signal<SearchResultItem[]>([]);
  mapReady = signal(false);
  currentLat = signal(9.032);
  currentLng = signal(38.7469);

  async ngAfterViewInit(): Promise<void> {
    if (!this.isBrowser || !this.mapContainer) return;

    const initial = this.parseCoords(this.latitude, this.longitude);
    this.currentLat.set(initial.lat);
    this.currentLng.set(initial.lng);

    try {
      const leafletMod = await import('leaflet');
      this.L = (leafletMod as any).default || leafletMod;
      this.initMap(initial.lat, initial.lng);
    } catch (err) {
      console.error('Failed to load Leaflet map library:', err);
      this.mapReady.set(true);
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['latitude'] || changes['longitude']) && this.map && this.marker) {
      const parsed = this.parseCoords(this.latitude, this.longitude, false);
      if (parsed.hasExplicit) {
        this.currentLat.set(parsed.lat);
        this.currentLng.set(parsed.lng);
        this.marker.setLatLng([parsed.lat, parsed.lng]);
        this.map.setView([parsed.lat, parsed.lng], Math.max(this.map.getZoom(), 14));
      }
    }
  }

  ngOnDestroy(): void {
    if (this.map) {
      this.map.remove();
      this.map = null;
      this.marker = null;
    }
  }

  private parseCoords(latStr: string, lngStr: string, fallback = true): { lat: number; lng: number; hasExplicit: boolean } {
    const lat = Number.parseFloat(String(latStr || '').trim());
    const lng = Number.parseFloat(String(lngStr || '').trim());
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng, hasExplicit: true };
    }
    return { lat: fallback ? 9.032 : this.currentLat(), lng: fallback ? 38.7469 : this.currentLng(), hasExplicit: false };
  }

  private initMap(lat: number, lng: number): void {
    if (!this.L || !this.mapContainer) return;
    const L = this.L;

    this.map = L.map(this.mapContainer.nativeElement, {
      center: [lat, lng],
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(this.map);

    const pinIcon = L.divIcon({
      className: 'pas-map-pin-icon',
      html: `<div style="width:26px;height:26px;border-radius:50% 50% 50% 0;background:#dc2626;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);transform:rotate(-45deg);"></div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 26],
    });

    this.marker = L.marker([lat, lng], {
      icon: pinIcon,
      draggable: !this.readonly,
    }).addTo(this.map);

    if (!this.readonly) {
      this.map.on('click', (e: any) => {
        const { lat: cLat, lng: cLng } = e.latlng;
        void this.movePin(cLat, cLng, true);
      });

      this.marker.on('dragend', () => {
        const pos = this.marker.getLatLng();
        void this.movePin(pos.lat, pos.lng, true);
      });
    }

    setTimeout(() => this.map?.invalidateSize(), 150);
    this.mapReady.set(true);
  }

  private async movePin(lat: number, lng: number, reverseLookup: boolean): Promise<void> {
    this.currentLat.set(lat);
    this.currentLng.set(lng);
    if (this.marker) {
      this.marker.setLatLng([lat, lng]);
    }
    if (this.map) {
      this.map.panTo([lat, lng]);
    }

    const baseEmit: MapPickedLocation = {
      latitude: lat.toFixed(6),
      longitude: lng.toFixed(6),
    };
    this.locationPicked.emit(baseEmit);

    if (reverseLookup) {
      try {
        const resp = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
          { headers: { Accept: 'application/json' } },
        );
        if (resp.ok) {
          const data: any = await resp.json();
          const addr = data?.address || {};
          const street = [addr.road || addr.suburb || addr.neighbourhood, addr.house_number]
            .filter(Boolean)
            .join(' ');
          const city = addr.city || addr.town || addr.village || addr.state || '';
          const zip = addr.postcode || '';
          this.locationPicked.emit({
            latitude: lat.toFixed(6),
            longitude: lng.toFixed(6),
            addressLine1: street || data?.display_name?.split(',').slice(0, 2).join(', ') || undefined,
            city: city || undefined,
            zipCode: zip || undefined,
            displayName: data?.display_name || undefined,
          });
        }
      } catch {
        // Offline or rate-limited; coordinates are already emitted.
      }
    }
  }

  async searchPlace(): Promise<void> {
    const q = this.searchQuery().trim();
    if (!q) {
      this.searchResults.set(PRESET_CITIES);
      return;
    }

    this.searching.set(true);
    const localMatches = PRESET_CITIES.filter((c) =>
      c.displayName.toLowerCase().includes(q.toLowerCase()),
    );

    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' } },
      );
      if (resp.ok) {
        const raw: any[] = await resp.json();
        const remote: SearchResultItem[] = (raw || []).map((item) => {
          const addr = item.address || {};
          return {
            displayName: String(item.display_name || q),
            lat: Number.parseFloat(item.lat),
            lng: Number.parseFloat(item.lon),
            addressLine1: [addr.road || addr.suburb, addr.neighbourhood].filter(Boolean).join(', ') || String(item.display_name || '').split(',').slice(0, 2).join(', '),
            city: addr.city || addr.town || addr.village || addr.state || '',
            zipCode: addr.postcode || '',
          };
        }).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lng));

        this.searchResults.set(remote.length > 0 ? remote : localMatches);
      } else {
        this.searchResults.set(localMatches);
      }
    } catch {
      this.searchResults.set(localMatches);
    } finally {
      this.searching.set(false);
    }
  }

  selectSearchResult(r: SearchResultItem): void {
    this.searchResults.set([]);
    this.currentLat.set(r.lat);
    this.currentLng.set(r.lng);
    if (this.marker) {
      this.marker.setLatLng([r.lat, r.lng]);
    }
    if (this.map) {
      this.map.setView([r.lat, r.lng], 15);
    }
    this.locationPicked.emit({
      latitude: r.lat.toFixed(6),
      longitude: r.lng.toFixed(6),
      addressLine1: r.addressLine1,
      city: r.city,
      zipCode: r.zipCode,
      displayName: r.displayName,
    });
  }

  locateMe(): void {
    if (!this.isBrowser || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void this.movePin(pos.coords.latitude, pos.coords.longitude, true);
        this.map?.setView([pos.coords.latitude, pos.coords.longitude], 15);
      },
      () => {},
    );
  }
}
