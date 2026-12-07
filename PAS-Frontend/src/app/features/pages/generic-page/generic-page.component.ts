import { Component, inject, signal, computed, viewChild, ElementRef, OnDestroy, OnInit, PLATFORM_ID, ChangeDetectorRef } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import jsQR from 'jsqr';
import { InventoryService, InventoryStockDto } from '../../../core/services/inventory.service';
import { ItemMasterService } from '../../../core/services/item-master.service';
import { QrCodeService } from '../../../core/services/qr-code.service';
import { PropertiesService } from '../../../core/services/properties.service';
import { ShelvesService } from '../../../core/services/shelves.service';

echarts.use([BarChart, LineChart, TooltipComponent, GridComponent, CanvasRenderer]);

@Component({
  selector: 'app-generic-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NgxEchartsDirective],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './generic-page.component.html',
  styleUrl: './generic-page.component.scss',
})
export class GenericPageComponent implements OnInit, OnDestroy {
  readonly route = inject(ActivatedRoute);
  readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly inventoryService = inject(InventoryService);
  private readonly itemMasterService = inject(ItemMasterService);
  private readonly qrCodeService = inject(QrCodeService);
  private readonly propertiesService = inject(PropertiesService);
  private readonly shelvesService = inject(ShelvesService);

  readonly pageTitle = this.route.snapshot.data['pageTitle'] || 'Page';
  readonly pageDescription = this.route.snapshot.data['pageDescription'] || '';
  readonly icon = this.route.snapshot.data['icon'] || 'bi bi-grid';
  readonly pageType = this.route.snapshot.data['pageType'] || 'placeholder';

  pageItems: any[] = [];
  recentActivities: any[] = [];
  topItems: any[] = [];
  recentScans: any[] = [];
  isScanning = false;
  isStreaming = false;
  manualQrCode = '';
  selectedScanId: number | string | null = null;
  quickScanSuggestions: string[] = [];
  avgScanTime = '0.8s';
  mediaStream: MediaStream | null = null;
  private scanInterval: ReturnType<typeof setInterval> | null = null;
  private timeRefreshInterval: ReturnType<typeof setInterval> | null = null;
  readonly cameraVideo = viewChild<ElementRef<HTMLVideoElement>>('cameraVideo');

  nowTick = signal(Date.now());
  scanCount = signal(0);
  scanResult = signal<any | null>(null);
  detailScan = signal<any | null>(null);
  scanErrors = signal(0);
  totalScans = signal(0);
  scanHistory = signal<number[]>([0, 0, 0, 0, 0, 0, 0]);

  ngOnInit(): void {
    if (this.pageType === 'scanner') {
      if (isPlatformBrowser(this.platformId)) {
        this.timeRefreshInterval = setInterval(() => {
          this.nowTick.set(Date.now());
          this.cdr.markForCheck();
        }, 5000);

        try {
          const saved = localStorage.getItem('pas_scanner_recent');
          const parsed: any[] = saved ? JSON.parse(saved) : [];
          const fallbackIso = new Date().toISOString();
          let migrated = false;

          this.recentScans = parsed.map((item) => {
            if (!item?.scannedAt) {
              migrated = true;
              return { ...item, scannedAt: fallbackIso };
            }
            return item;
          });

          if (migrated) {
            localStorage.setItem('pas_scanner_recent', JSON.stringify(this.recentScans));
          }

          if (this.recentScans.length > 0) {
            this.scanCount.set(this.recentScans.length);
          }
        } catch {
          this.recentScans = [];
        }
      }

      this.inventoryService.getStockOverview({ pageSize: 6 }).subscribe({
        next: (res) => {
          if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
            this.quickScanSuggestions = res.data.map(i => i.sku).filter(Boolean).slice(0, 4);
          }
        }
      });

      this.inventoryService.getStockMovements({ pageSize: 100 }).subscribe({
        next: (res) => {
          if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
            const counts = [0, 0, 0, 0, 0, 0, 0];
            const now = Date.now();
            const oneDay = 24 * 60 * 60 * 1000;
            for (const m of res.data) {
              const dt = new Date(m.movementDate || (m as any).createdDate).getTime();
              if (!isNaN(dt)) {
                const diff = Math.floor((now - dt) / oneDay);
                if (diff >= 0 && diff < 7) {
                  counts[6 - diff]++;
                }
              }
            }
            this.scanHistory.set(counts);
          }
        }
      });
    }
  }
  scanAnimation = signal<'idle' | 'success' | 'error'>('idle');
  scanTimeline = signal<{ type: 'success' | 'error'; itemName: string; time: string; scannedAt?: string }[]>([]);
  scanTimes: number[] = [];

  readonly scanSuccessRate = computed(() =>
    this.totalScans() > 0
      ? Math.round(((this.totalScans() - this.scanErrors()) / this.totalScans()) * 100)
      : 100
  );

  readonly statusText = computed(() => {
    if (this.scanAnimation() === 'success') return 'Found';
    if (this.isScanning) return 'Scanning';
    return 'Standby';
  });

  readonly scanChartOption = computed(() => ({
    tooltip: { trigger: 'axis' },
    xAxis: {
      type: 'category',
      data: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      axisLabel: { color: '#94a3b8' },
    },
    yAxis: {
      type: 'value',
      axisLabel: { color: '#94a3b8' },
      splitLine: { lineStyle: { color: '#334155', type: 'dashed' } },
    },
    series: [{
      data: this.scanHistory(),
      type: 'line',
      smooth: true,
      symbol: 'circle',
      symbolSize: 8,
      lineStyle: { width: 3, color: '#3b82f6' },
      areaStyle: {
        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: 'rgba(59, 130, 246, 0.5)' },
          { offset: 1, color: 'rgba(59, 130, 246, 0.02)' },
        ]),
      },
      itemStyle: { color: '#3b82f6' },
    }],
    grid: { left: '10%', right: '10%', top: '15%', bottom: '15%' },
  }));


  getStatusClass(status: string): string {
    const statusLower = status.toLowerCase();
    if (statusLower === 'active' || statusLower === 'approved' || statusLower === 'completed' || statusLower === 'received') {
      return 'status-success';
    }
    if (statusLower === 'pending' || statusLower === 'in progress') {
      return 'status-warning';
    }
    if (statusLower === 'inactive' || statusLower === 'rejected' || statusLower === 'failed') {
      return 'status-danger';
    }
    return 'status-info';
  }

  lastBackupDate = '—';
  databaseSize = '—';
  backupHistory: { id: number; name: string; date: string; size: string }[] = [];

  goToAddPage(): void {
    const currentUrl = this.router.url;
    
    const rolePrefix = this.getRolePrefix(currentUrl);
    if (currentUrl.includes('/properties')) {
      this.router.navigate([`${rolePrefix}/properties/add`]);
    } else if (currentUrl.includes('/locations')) {
      this.router.navigate([`${rolePrefix}/locations/add`]);
    } else if (currentUrl.includes('/safety-boxes')) {
      this.router.navigate([`${rolePrefix}/safety-boxes/add`]);
    } else if (currentUrl.includes('/inventory/movements')) {
      this.router.navigate([rolePrefix === '/admin' ? '/admin/inventory' : `${rolePrefix}/inventory/adjustment`]);
    } else if (currentUrl.includes('/inventory')) {
      this.router.navigate([rolePrefix === '/admin' ? '/admin/inventory' : `${rolePrefix}/inventory/adjustment`]);
    } else if (currentUrl.includes('/requisitions')) {
      this.router.navigate([`${rolePrefix}/requisitions`]);
    } else if (currentUrl.includes('/receiving')) {
      this.router.navigate([`${rolePrefix}/receiving/grn`]);
    } else if (currentUrl.includes('/users')) {
      this.router.navigate([`${rolePrefix}/users/add`]);
    } else if (currentUrl.includes('/warehouses')) {
      this.router.navigate([`${rolePrefix}/warehouses/add`]);
    } else if (currentUrl.includes('/shelves')) {
      this.router.navigate([`${rolePrefix}/shelves/add`]);
    } else if (currentUrl.includes('/catalog')) {
      this.router.navigate([`${rolePrefix}/catalog/add`]);
    } else if (currentUrl.includes('/issuing')) {
      this.router.navigate([`${rolePrefix}/issuing/create`]);
    }

    else {
      this.router.navigate(['../add'], { relativeTo: this.route });
    }
  }

  private getRolePrefix(url: string): string {
    if (url.startsWith('/admin')) return '/admin';
    if (url.startsWith('/storekeeper')) return '/storekeeper';
    if (url.startsWith('/manager')) return '/manager';
    if (url.startsWith('/compliance-officer')) return '/compliance-officer';
    if (url.startsWith('/employee')) return '/employee';
    return '/admin';
  }

  async toggleCamera(): Promise<void> {
    if (this.isStreaming) {
      this.stopCamera();
    } else {
      await this.startCamera();
    }
  }

  private async startCamera(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.showToast('Camera not available (insecure context or no browser support)', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      this.mediaStream = stream;

      const videoEl = this.cameraVideo()?.nativeElement;
      if (videoEl) {
        videoEl.srcObject = stream;
      }

      this.isScanning = true;
      this.isStreaming = true;
      this.showToast('Camera activated', 'success');
    } catch (err: any) {
      this.showToast(`Camera error: ${err?.message || err?.name || 'denied'}`, 'error');
      this.isScanning = false;
      this.isStreaming = false;
    }
  }

  onVideoReady(): void {
    this.startScanning();
  }

  private startScanning(): void {
    this.stopScanning();
    this.scanInterval = setInterval(() => this.scanFrame(), 300);
  }

  private stopScanning(): void {
    if (this.scanInterval) {
      clearInterval(this.scanInterval);
      this.scanInterval = null;
    }
  }

  private scanFrame(): void {
    const videoEl = this.cameraVideo()?.nativeElement;
    if (!videoEl || videoEl.readyState < 2) return;

    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'dontInvert' });

    if (code) {
      this.stopScanning();
      this.handleQrResult(code.data);
    }
  }

  private stopCamera(): void {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
      this.mediaStream = null;
    }
    const videoEl = this.cameraVideo()?.nativeElement;
    if (videoEl) {
      videoEl.srcObject = null;
    }
    this.stopScanning();
    this.isScanning = false;
    this.isStreaming = false;
    this.scanAnimation.set('idle');
  }
  private handleQrResult(data: string): void {
    this.performItemLookup(data);
  }


  clearScanner(): void {
    this.stopCamera();
    this.manualQrCode = '';
    this.selectedScanId = null;
    this.scanResult.set(null);
    this.scanAnimation.set('idle');
  }

  clearScanResult(): void {
    this.scanResult.set(null);
    this.selectedScanId = null;
  }

  fillManualCode(code: string): void {
    this.manualQrCode = code;
  }

  ngOnDestroy(): void {
    this.stopCamera();
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    if (this.timeRefreshInterval) clearInterval(this.timeRefreshInterval);
  }

  toast = signal<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  private toastTimeout: ReturnType<typeof setTimeout> | null = null;

  showToast(message: string, type: 'success' | 'error' | 'info' = 'info'): void {
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toast.set({ message, type });
    this.toastTimeout = setTimeout(() => this.toast.set(null), 3000);
  }

  lookupQR(): void {
    if (this.manualQrCode.trim()) {
      const code = this.manualQrCode.trim();
      this.manualQrCode = '';
      this.performItemLookup(code);
    }
  }

  private performItemLookup(rawCode: string): void {
    const rawTrimmed = (rawCode || '').trim();
    if (!rawTrimmed) return;

    const decoded = this.qrCodeService.decodePayload(rawTrimmed);
    let code = decoded.tagNumber || decoded.serialNumber || decoded.name || rawTrimmed;
    if (rawTrimmed.startsWith('PAS-ITEM:') || rawTrimmed.startsWith('PAS-PROP:')) {
      const parts = rawTrimmed.split(':');
      if (parts[1]) code = parts[1].trim();
    }

    const startTime = performance.now();
    this.totalScans.update((t) => t + 1);
    const termLower = code.toLowerCase();
    const rawLower = rawTrimmed.toLowerCase();

    this.inventoryService.getStockOverview({ searchTerm: code, pageSize: 20 }).subscribe({
      next: (res) => {
        const elapsed = (performance.now() - startTime) / 1000;
        this.updateScanTiming(elapsed);

        const items: InventoryStockDto[] = Array.isArray(res.data) ? res.data : [];
        const matchedItem =
          items.find(
            (i) =>
              i.sku?.toLowerCase() === termLower ||
              i.sku?.toLowerCase() === rawLower ||
              i.shelfLocation?.toLowerCase() === termLower ||
              String(i.itemId || '').toLowerCase() === termLower ||
              String(i.id || '').toLowerCase() === termLower
          ) ||
          items.find(
            (i) =>
              i.sku?.toLowerCase().includes(termLower) ||
              i.itemName?.toLowerCase().includes(termLower) ||
              i.shelfLocation?.toLowerCase().includes(termLower)
          );

        if (matchedItem) {
          this.scanCount.update((c) => c + 1);
          this.scanAnimation.set('success');

          const qty = Number(matchedItem.currentQuantity ?? matchedItem.currentStock ?? 0);
          const reserved = Number(matchedItem.reservedQuantity ?? matchedItem.reservedStock ?? 0);
          const available = Number(matchedItem.availableQuantity ?? matchedItem.availableStock ?? (qty - reserved));
          const minStock = Number(matchedItem.minStockLevel ?? matchedItem.minimumThreshold ?? 0);
          const status =
            qty <= 0 ? 'Out of Stock'
              : minStock > 0 && qty <= minStock ? 'Low Stock'
                : 'In Stock';

          const locationText = [matchedItem.warehouseName, matchedItem.shelfLocation].filter(Boolean).join(' — ') || 'Main Warehouse';
          const nowIso = new Date().toISOString();
          const scanItem = {
            id: matchedItem.id || matchedItem.itemId || String(Date.now()),
            itemName: matchedItem.itemName || 'Inventory Item',
            sku: matchedItem.sku || code.toUpperCase(),
            location: locationText,
            scannedAt: nowIso,
            time: 'Just now',
            status,
            quantity: qty,
            available,
            unitOfMeasure: matchedItem.unitOfMeasure || 'PCS',
          };

          this.scanResult.set(scanItem);
          this.selectedScanId = scanItem.id;
          this.addScanToRecent(scanItem);
          this.showToast(`Found: ${scanItem.itemName} (${scanItem.quantity} ${scanItem.unitOfMeasure})`, 'success');
        } else {
          this.itemMasterService.searchItemMasters(code).subscribe({
            next: (catalogItems) => {
              if (catalogItems && catalogItems.length > 0) {
                const cat =
                  catalogItems.find((c) => c.sku?.toLowerCase() === termLower) || catalogItems[0];
                const qty = Number(cat.currentStock ?? cat.stockQuantity ?? 0);
                const available = Number(cat.availableStock ?? qty);
                const minStock = Number(cat.minStockLevel ?? 0);
                const status =
                  qty <= 0 ? 'Out of Stock'
                    : cat.isLowStock || (minStock > 0 && qty <= minStock) ? 'Low Stock'
                      : 'In Stock';

                this.scanCount.update((c) => c + 1);
                this.scanAnimation.set('success');
                const nowIso = new Date().toISOString();
                const scanItem = {
                  id: String(cat.id || Date.now()),
                  itemName: cat.itemName,
                  sku: cat.sku,
                  location: 'Not assigned to shelf',
                  scannedAt: nowIso,
                  time: 'Just now',
                  status,
                  quantity: qty,
                  available,
                  unitOfMeasure: cat.unitOfMeasure || 'PCS',
                };
                this.scanResult.set(scanItem);
                this.selectedScanId = scanItem.id;
                this.addScanToRecent(scanItem);
                this.showToast(`Catalog Item: ${scanItem.itemName}`, 'success');
              } else {
                this.fallbackLookupPropertyOrShelf(rawTrimmed, code);
              }
            },
            error: () => {
              this.fallbackLookupPropertyOrShelf(rawTrimmed, code);
            },
          });
        }

        setTimeout(() => {
          this.scanAnimation.set('idle');
          if (this.isStreaming) this.startScanning();
        }, 1800);
      },
      error: () => {
        this.scanErrors.update((e) => e + 1);
        this.scanAnimation.set('error');
        this.showToast('Failed to connect to database.', 'error');
        setTimeout(() => this.scanAnimation.set('idle'), 1800);
      },
    });
  }

  private fallbackLookupPropertyOrShelf(rawCode: string, term: string): void {
    this.propertiesService.getByQr(rawCode).subscribe({
      next: (propRes: any) => {
        if (propRes?.success && propRes.data) {
          const p = propRes.data;
          this.scanCount.update((c) => c + 1);
          this.scanAnimation.set('success');
          const scanItem = {
            id: String(p.id),
            itemName: p.name || 'Property Asset',
            sku: p.tagNumber || p.serialNumber || rawCode,
            location: p.locationName || 'Property Location',
            scannedAt: new Date().toISOString(),
            time: 'Just now',
            status: 'In Stock',
            quantity: Number(p.quantity ?? 1),
            available: Number(p.quantity ?? 1),
            unitOfMeasure: 'Units',
          };
          this.scanResult.set(scanItem);
          this.selectedScanId = scanItem.id;
          this.addScanToRecent(scanItem);
          this.showToast(`Matched property: ${scanItem.itemName} (${scanItem.sku})`, 'success');
          return;
        }
        this.lookupShelfByQr(rawCode, term);
      },
      error: () => this.lookupShelfByQr(rawCode, term),
    });
  }

  private lookupShelfByQr(rawCode: string, term: string): void {
    this.shelvesService.getAll({ searchTerm: term, pageSize: 20 }).subscribe({
      next: (shelfRes) => {
        const shelves = Array.isArray(shelfRes?.data) ? shelfRes.data : [];
        const needle = rawCode.toLowerCase();
        const termLower = term.toLowerCase();
        const shelf = shelves.find(
          (s) =>
            String(s.qrCodeValue || '').toLowerCase() === needle ||
            String(s.fullAddress || s.shelfCode || '').toLowerCase() === termLower ||
            String(s.id || '').toLowerCase() === needle,
        ) || shelves[0];

        if (shelf) {
          this.scanCount.update((c) => c + 1);
          this.scanAnimation.set('success');
          const scanItem = {
            id: String(shelf.id),
            itemName: `Shelf ${shelf.fullAddress || shelf.shelfCode || shelf.id}`,
            sku: shelf.qrCodeValue || shelf.fullAddress || shelf.id,
            location: shelf.warehouseName || 'Warehouse',
            scannedAt: new Date().toISOString(),
            time: 'Just now',
            status: shelf.isActive ? 'In Stock' : 'Out of Stock',
            quantity: Number(shelf.totalQuantity ?? shelf.itemCount ?? 0),
            available: Number(shelf.capacity ?? 0),
            unitOfMeasure: 'Shelf Cap',
          };
          this.scanResult.set(scanItem);
          this.selectedScanId = scanItem.id;
          this.addScanToRecent(scanItem);
          this.showToast(`Matched shelf: ${scanItem.itemName}`, 'success');
          return;
        }
        this.scanErrors.update((e) => e + 1);
        this.scanAnimation.set('error');
        this.showToast(`No item, property, or shelf found matching "${term}"`, 'error');
      },
      error: () => {
        this.scanErrors.update((e) => e + 1);
        this.scanAnimation.set('error');
        this.showToast(`No item, property, or shelf found matching "${term}"`, 'error');
      },
    });
  }

  private addScanToRecent(scan: any): void {
    const scannedAt = scan.scannedAt || new Date().toISOString();
    this.scanTimeline.update((list) => [
      { type: 'success' as const, itemName: scan.itemName, time: 'Just now', scannedAt },
      ...list,
    ].slice(0, 5));
    this.recentScans = [scan, ...this.recentScans.filter((s) => s.sku !== scan.sku)].slice(0, 8);
    try {
      localStorage.setItem('pas_scanner_recent', JSON.stringify(this.recentScans));
    } catch { }
  }

  formatRelativeTime(entry: { scannedAt?: string; time?: string } | null | undefined): string {
    const now = this.nowTick();
    if (!entry?.scannedAt) return entry?.time || 'Just now';

    const ts = new Date(entry.scannedAt).getTime();
    if (isNaN(ts)) return entry.time || 'Just now';

    const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
    if (diffSec < 10) return 'Just now';
    if (diffSec < 60) return `${diffSec}s ago`;

    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} ${diffMin === 1 ? 'min' : 'mins'} ago`;

    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} ${diffHr === 1 ? 'hr' : 'hrs'} ago`;

    const diffDays = Math.floor(diffHr / 24);
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays} days ago`;

    return new Date(ts).toLocaleDateString();
  }
  

  private updateScanTiming(elapsed: number): void {
    this.scanTimes.push(elapsed);
    if (this.scanTimes.length > 50) this.scanTimes.shift();
    const avg = this.scanTimes.reduce((a, b) => a + b, 0) / this.scanTimes.length;
    this.avgScanTime = avg < 1 ? `${Math.round(avg * 10) / 10}s` : `${Math.round(avg)}s`;
  }

  selectScan(id: number | string): void {
    this.selectedScanId = id;
    const scan = this.recentScans.find((s) => String(s.id) === String(id));
    if (scan) {
      this.showToast(`Selected: ${scan.itemName}`, 'info');
    }
  }

  viewScanDetails(id: number | string): void {
    const scan =
      this.recentScans.find((s) => String(s.id) === String(id)) ||
      (String(this.scanResult()?.id) === String(id) ? this.scanResult() : null);

    if (scan) {
      this.selectedScanId = id;
      this.scanResult.set(scan);
      this.detailScan.set(scan);
    } else {
      this.showToast('Item not found', 'error');
    }
  }

  closeScanDetailsModal(): void {
    this.detailScan.set(null);
  }

  issueItem(id: number | string): void {
    const scan = this.recentScans.find((s) => String(s.id) === String(id)) || this.scanResult();
    if (scan) {
      this.router.navigate(['/storekeeper/issuing'], {
        queryParams: { sku: scan.sku, itemName: scan.itemName },
      });
    }
  }

  receiveItem(id: number | string): void {
    const scan = this.recentScans.find((s) => String(s.id) === String(id)) || this.scanResult();
    if (scan) {
      this.router.navigate(['/storekeeper/receiving'], {
        queryParams: { sku: scan.sku, itemName: scan.itemName },
      });
    }
  }

  exportData(): void {
    this.showToast('Exporting data...', 'info');
    setTimeout(() => this.showToast('Export completed', 'success'), 1500);
  }

  applyFilters(): void {
    this.showToast('Filters applied', 'info');
  }

  refreshData(): void {
    this.showToast('Refreshing data...', 'info');
    setTimeout(() => this.showToast('Data refreshed', 'success'), 800);
  }

  viewItem(item: any): void {
    this.showToast(`Viewing: ${item.name}`, 'info');
  }

  editItem(item: any): void {
    this.showToast(`Editing: ${item.name}`, 'info');
  }

  deleteItem(item: any): void {
    this.showToast(`Deleted: ${item.name}`, 'success');
  }

  goToPage(page: number): void {
    this.showToast(`Navigating to page ${page}`, 'info');
  }

  cancelForm(): void {
    this.showToast('Form cancelled', 'info');
  }

  saveDraft(): void {
    this.showToast('Draft saved', 'success');
  }

  submitForm(): void {
    this.showToast('Form submitted successfully', 'success');
  }

  viewDetails(item: any): void {
    this.showToast(`Viewing details: ${item.name}`, 'info');
  }

  editListItem(item: any): void {
    this.showToast(`Editing: ${item.name}`, 'info');
  }

  configureSchedule(): void {
    this.showToast('Opening schedule configuration...', 'info');
    setTimeout(() => this.showToast('Schedule updated', 'success'), 1500);
  }

  downloadBackup(backup: any): void {
    this.showToast(`Downloading: ${backup.name}`, 'info');
    setTimeout(() => this.showToast('Download complete', 'success'), 2000);
  }

  deleteBackup(backup: any): void {
    this.showToast(`Deleted backup: ${backup.name}`, 'success');
  }

  saveSettings(): void {
    this.showToast('Settings saved', 'success');
  }

  createBackup(): void {
    this.showToast('Backup started...', 'info');
    setTimeout(() => this.showToast('Backup completed successfully!', 'success'), 2000);
  }

  restoreBackup(id: number): void {
    const backup = this.backupHistory.find(b => b.id === id);
    if (backup) {
      this.showToast(`Restoring: ${backup.name}`, 'info');
      setTimeout(() => this.showToast('Restore completed!', 'success'), 2000);
    }
  }
}
