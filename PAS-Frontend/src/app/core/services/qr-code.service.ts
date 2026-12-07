import { Injectable } from '@angular/core';

export interface DecodedQrPayload {
  raw: string;
  format: 'JSON' | 'URL' | 'PAS Asset Tag' | 'Key-Value' | 'Barcode / Serial';
  tagNumber?: string;
  name?: string;
  serialNumber?: string;
  modelNumber?: string;
  unitPrice?: number;
  quantity?: number;
  description?: string;
  fields: { key: string; value: string }[];
}

/**
 * QrCodeService
 *
 * Renders QR code PNGs (`qrcode`) and decodes structured or plain company QR / barcode payloads.
 */
@Injectable({ providedIn: 'root' })
export class QrCodeService {

  /**
   * Generates a QR code PNG data URL from the given text payload.
   */
  async toDataUrl(text: string, size = 200): Promise<string> {
    const QRCode = await import('qrcode');
    return QRCode.toDataURL(text, {
      width: size,
      margin: 2,
      color: { dark: '#1e293b', light: '#ffffff' },
    });
  }

  /**
   * Downloads a QR code as a PNG file named after the item/product.
   */
  async download(payload: string, productName: string): Promise<void> {
    const dataUrl = await this.toDataUrl(payload, 400);
    const safeName = (productName || 'qr-code')
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '_');
    const finalName = safeName || 'qr-code';
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = finalName.endsWith('.png') ? finalName : `${finalName}.png`;
    link.click();
  }

  /**
   * Renders a QR code into an HTMLCanvasElement in-place.
   */
  async renderToCanvas(payload: string, canvas: HTMLCanvasElement, size = 200): Promise<void> {
    const QRCode = await import('qrcode');
    await QRCode.toCanvas(canvas, payload, { width: size, margin: 2 });
  }

  /**
   * Decodes a scanned company QR code or barcode into structured fields when possible
   * (JSON, URL query parameters, PAS Asset Tag, delimited key-value pairs, or plain barcode/serial).
   */
  decodePayload(rawText: string): DecodedQrPayload {
    const raw = (rawText || '').trim();
    const fields: { key: string; value: string }[] = [];
    const result: DecodedQrPayload = {
      raw,
      format: 'Barcode / Serial',
      fields,
    };

    if (!raw) return result;

    // 1. JSON payload
    if ((raw.startsWith('{') && raw.endsWith('}')) || (raw.startsWith('[') && raw.endsWith(']'))) {
      try {
        const obj = JSON.parse(raw);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          result.format = 'JSON';
          for (const [k, v] of Object.entries(obj)) {
            if (v !== null && v !== undefined && v !== '') {
              fields.push({ key: k, value: String(v) });
              this.assignMappedField(result, k, String(v));
            }
          }
          return result;
        }
      } catch {
        // Not valid JSON
      }
    }

    // 2. URL with query parameters or path segments
    if (/^https?:\/\//i.test(raw)) {
      try {
        const url = new URL(raw);
        result.format = 'URL';
        url.searchParams.forEach((v, k) => {
          if (v) {
            fields.push({ key: k, value: v });
            this.assignMappedField(result, k, v);
          }
        });
        if (fields.length === 0) {
          const lastSeg = url.pathname.split('/').filter(Boolean).pop();
          if (lastSeg) {
            fields.push({ key: 'Asset Code', value: lastSeg });
            result.tagNumber = lastSeg;
          }
        }
        return result;
      } catch {
        // Fallback below
      }
    }

    // 3. PAS Asset format: PAS-PROP:<TAG>:<ID> or PAS:<SKU>:<ID>
    if (raw.startsWith('PAS-PROP:') || raw.startsWith('PAS:')) {
      const parts = raw.split(':');
      result.format = 'PAS Asset Tag';
      if (parts[1]) {
        result.tagNumber = parts[1];
        fields.push({ key: 'Tag / SKU', value: parts[1] });
      }
      if (parts[2]) {
        fields.push({ key: 'System ID', value: parts[2] });
      }
      return result;
    }

    // 4. Delimited key=value or key:value pairs (newlines, semicolons, or pipes)
    const segments = raw.split(/[\r\n;|]+/).map((s) => s.trim()).filter(Boolean);
    const kvPairs = segments
      .map((seg) => seg.match(/^([a-zA-Z0-9 _-]+?)\s*[:=]\s*(.+)$/))
      .filter((m): m is RegExpMatchArray => m !== null);

    if (kvPairs.length >= 2) {
      result.format = 'Key-Value';
      for (const m of kvPairs) {
        const k = m[1].trim();
        const v = m[2].trim();
        fields.push({ key: k, value: v });
        this.assignMappedField(result, k, v);
      }
      return result;
    }

    // 5. Plain 1D barcode / company serial / tag string
    result.format = 'Barcode / Serial';
    result.serialNumber = raw;
    fields.push({ key: 'Code / Serial', value: raw });
    return result;
  }

  private assignMappedField(target: DecodedQrPayload, rawKey: string, value: string): void {
    const k = rawKey.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (['tag', 'tagnumber', 'assettag', 'code', 'sku', 'barcode'].includes(k)) {
      target.tagNumber ??= value;
    } else if (['name', 'propertyname', 'itemname', 'title', 'product'].includes(k)) {
      target.name ??= value;
    } else if (['sn', 'serial', 'serialnumber', 'serialno'].includes(k)) {
      target.serialNumber ??= value;
    } else if (['model', 'modelnumber', 'modelno'].includes(k)) {
      target.modelNumber ??= value;
    } else if (['price', 'unitprice', 'cost', 'value'].includes(k)) {
      const parsed = Number(value.replace(/[^0-9.-]/g, ''));
      if (Number.isFinite(parsed) && parsed > 0) target.unitPrice ??= parsed;
    } else if (['qty', 'quantity'].includes(k)) {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed > 0) target.quantity ??= parsed;
    } else if (['desc', 'description', 'notes'].includes(k)) {
      target.description ??= value;
    }
  }
}
