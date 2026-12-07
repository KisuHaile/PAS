import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';

import { ItemMasterApi } from '../../services/item-master-api';
import { QrCodeService } from '../../../../../core/services/qr-code.service';

@Component({
  selector: 'app-item-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-detail.html',
  styleUrl: './item-detail.css',
})
export class ItemDetail {
  private readonly itemApi = inject(ItemMasterApi);
  private readonly qrService = inject(QrCodeService);

  protected readonly items = this.itemApi.items;
  protected readonly selectedId = signal('');
  protected readonly detail = computed(() =>
    this.selectedId() ? this.itemApi.getById(this.selectedId()) : undefined,
  );
  protected readonly qrDataUrl = signal<string | null>(null);
  protected readonly qrPayload = computed(() => {
    const item = this.detail();
    if (!item) return null;
    return item.qrCode?.trim() || `PAS:${item.sku}:${item.id}`;
  });

  constructor() {
    effect(() => {
      const items = this.items();
      if (items.length > 0 && !this.selectedId()) {
        this.selectedId.set(String(items[0].id));
      }
    });

    effect(() => {
      const payload = this.qrPayload();
      if (!payload) {
        this.qrDataUrl.set(null);
        return;
      }
      void this.qrService.toDataUrl(payload, 180).then((url) => this.qrDataUrl.set(url));
    });
  }

  protected selectItem(id: string): void {
    this.selectedId.set(id);
  }

  protected async downloadQr(): Promise<void> {
    const payload = this.qrPayload();
    const item = this.detail();
    if (!payload || !item) return;
    await this.qrService.download(payload, item.itemName?.trim() || item.sku || 'item');
  }
}
