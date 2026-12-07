import {
  Component,
  OnDestroy,
  input,
  output,
  signal,
  AfterViewInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

/**
 * QrScannerModalComponent
 *
 * Scans a company-provided QR code or 1D/2D barcode using:
 *  1) Live camera via `html5-qrcode` (with native BarcodeDetector when available)
 *  2) Uploaded image file decoded through a 4-engine pipeline:
 *     - Native browser `BarcodeDetector`
 *     - `jsqr` (with normal + inverted attempts across rotations & Otsu binarization)
 *     - `@ericblade/quagga2` (1D barcodes: Code-128, EAN-13/8, UPC-A/E, Code-39/93, ITF, Codabar)
 *     - `html5-qrcode` `scanFile` fallback (DataMatrix, PDF417, Aztec, QR, 1D)
 *  3) Direct manual / USB-scanner keyboard entry fallback
 */
@Component({
  selector: 'app-qr-scanner-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="qr-scanner-backdrop" (click)="close()">
      <div class="qr-scanner-card" (click)="$event.stopPropagation()">
        <div class="qr-scanner-header">
          <h3><i class="bi bi-qr-code-scan"></i> {{ title() }}</h3>
          <button type="button" class="btn-close-qr" (click)="close()" title="Close">
            <i class="bi bi-x-lg"></i>
          </button>
        </div>

        <div class="qr-scanner-body">
          @if (errorMsg()) {
            <div class="qr-alert">
              <i class="bi bi-exclamation-triangle-fill"></i>
              <span>{{ errorMsg() }}</span>
            </div>
          }

          <div [id]="readerId" class="qr-reader-box"></div>

          <div class="qr-upload-fallback">
            <label class="qr-upload-label">
              <i class="bi bi-image"></i>
              {{ isProcessingFile() ? 'Decoding image...' : 'Or scan QR/Barcode from image file' }}
              <input type="file" accept="image/*" (change)="onFileSelected($event)" hidden />
            </label>
          </div>

          <div class="qr-manual-fallback">
            <label class="qr-manual-label">Or enter / USB-scan code manually</label>
            <div class="qr-manual-row">
              <input
                type="text"
                [(ngModel)]="manualCode"
                (keyup.enter)="submitManual()"
                placeholder="Type or scan barcode digits..."
                class="qr-manual-input"
              />
              <button type="button" class="btn-apply-qr" (click)="submitManual()" [disabled]="!manualCode.trim()">
                Apply
              </button>
            </div>
          </div>
        </div>

        <div class="qr-scanner-footer">
          <button type="button" class="btn-cancel-qr" (click)="close()">Cancel</button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .qr-scanner-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.65);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1200;
      padding: 1rem;
    }
    .qr-scanner-card {
      width: 100%;
      max-width: 460px;
      background: var(--surface-card, #ffffff);
      border: 1px solid var(--surface-border, #e2e8f0);
      border-radius: 1rem;
      overflow: hidden;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25);
    }
    .qr-scanner-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 1rem 1.25rem;
      border-bottom: 1px solid var(--surface-border, #e2e8f0);
    }
    .qr-scanner-header h3 {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 700;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      color: var(--text-color, #0f172a);
    }
    .btn-close-qr {
      background: transparent;
      border: none;
      font-size: 1rem;
      cursor: pointer;
      color: var(--text-color-muted, #64748b);
    }
    .qr-scanner-body {
      padding: 1rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }
    .qr-reader-box {
      width: 100%;
      min-height: 240px;
      border-radius: 0.75rem;
      overflow: hidden;
      background: #0f172a;
    }
    .qr-alert {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.65rem 0.85rem;
      border-radius: 0.5rem;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.85rem;
    }
    .qr-upload-fallback {
      display: flex;
      justify-content: center;
    }
    .qr-upload-label {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.55rem 1rem;
      border-radius: 0.5rem;
      border: 1px dashed var(--primary-color, #6366f1);
      color: var(--primary-color, #6366f1);
      cursor: pointer;
      font-size: 0.85rem;
      font-weight: 600;
    }
    .qr-manual-fallback {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      padding-top: 0.5rem;
      border-top: 1px solid var(--surface-border, #e2e8f0);
    }
    .qr-manual-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--text-color-muted, #64748b);
    }
    .qr-manual-row {
      display: flex;
      gap: 0.5rem;
    }
    .qr-manual-input {
      flex: 1;
      padding: 0.5rem 0.75rem;
      border-radius: 0.5rem;
      border: 1px solid var(--surface-border, #cbd5e1);
      font-size: 0.875rem;
    }
    .btn-apply-qr {
      padding: 0.5rem 0.9rem;
      border-radius: 0.5rem;
      border: none;
      background: var(--primary-color, #6366f1);
      color: #ffffff;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-apply-qr:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .qr-scanner-footer {
      display: flex;
      justify-content: flex-end;
      padding: 0.85rem 1.25rem;
      border-top: 1px solid var(--surface-border, #e2e8f0);
    }
    .btn-cancel-qr {
      padding: 0.5rem 1rem;
      border-radius: 0.5rem;
      border: 1px solid var(--surface-border, #cbd5e1);
      background: transparent;
      cursor: pointer;
      font-weight: 600;
    }
  `]
})
export class QrScannerModalComponent implements AfterViewInit, OnDestroy {
  readonly title = input('Scan Company QR / Barcode');
  readonly scanned = output<string>();
  readonly closed = output<void>();

  readonly readerId = 'pas-qr-reader-' + Math.random().toString(36).slice(2, 9);
  readonly errorMsg = signal<string | null>(null);
  readonly isProcessingFile = signal(false);
  manualCode = '';

  private scannerInstance: any = null;
  private isScanning = false;

  private async getSupportedFormats(mod: any): Promise<any[]> {
    const f = mod.Html5QrcodeSupportedFormats;
    return [
      f.QR_CODE,
      f.CODE_128,
      f.CODE_39,
      f.CODE_93,
      f.CODABAR,
      f.EAN_13,
      f.EAN_8,
      f.ITF,
      f.UPC_A,
      f.UPC_E,
      f.DATA_MATRIX,
      f.AZTEC,
      f.PDF_417,
    ].filter((v) => v !== undefined);
  }

  private async createScanner(): Promise<any> {
    const mod = await import('html5-qrcode');
    const formatsToSupport = await this.getSupportedFormats(mod);
    return new mod.Html5Qrcode(this.readerId, {
      formatsToSupport,
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      verbose: false,
    });
  }

  async ngAfterViewInit(): Promise<void> {
    try {
      this.scannerInstance = await this.createScanner();
      await this.scannerInstance.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 180 } },
        (decodedText: string) => {
          this.handleDecoded(decodedText);
        },
        () => {
          // Per-frame decode misses are expected
        }
      );
      this.isScanning = true;
    } catch {
      this.errorMsg.set('Camera not accessible. Upload a QR/barcode image or enter the code below.');
    }
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.errorMsg.set(null);
    this.isProcessingFile.set(true);

    try {
      if (this.isScanning) {
        await this.stopCamera();
      }

      // Stage 1: Fast native BarcodeDetector on raw file
      const nativeCode = await this.tryNativeBarcodeDetector(file);
      if (nativeCode) {
        this.handleDecoded(nativeCode);
        return;
      }

      // Stage 2: Build normalized canvases (0 deg, 90 deg, 180 deg, 270 deg; normal + Otsu B/W)
      const passes: { angle: number; binarize: boolean }[] = [
        { angle: 0, binarize: false },
        { angle: 0, binarize: true },
        { angle: 90, binarize: false },
        { angle: 90, binarize: true },
        { angle: 180, binarize: false },
        { angle: 270, binarize: false },
      ];

      for (const pass of passes) {
        const rendered = await this.renderCanvasVariant(file, pass.angle, pass.binarize);
        if (!rendered) continue;

        // 2a. jsQR directly on canvas ImageData (handles normal + inverted QR codes)
        const qrText = await this.tryJsQr(rendered.imageData);
        if (qrText) {
          this.handleDecoded(qrText);
          return;
        }

        // 2b. ZXing MultiFormatReader (TRY_HARDER + Hybrid & GlobalHistogram binarizers for 1D/2D barcodes)
        const zxingDirect = await this.tryZxingDirect(rendered.imageData);
        if (zxingDirect) {
          this.handleDecoded(zxingDirect);
          return;
        }

        // 2c. Native BarcodeDetector on normalized canvas blob
        const nativeVar = await this.tryNativeBarcodeDetector(rendered.file);
        if (nativeVar) {
          this.handleDecoded(nativeVar);
          return;
        }

        // 2d. html5-qrcode scanFile fallback (DataMatrix, Aztec, PDF417, etc.)
        if (!this.scannerInstance) {
          this.scannerInstance = await this.createScanner();
        }
        try {
          const zxingText: string = await this.scannerInstance.scanFile(rendered.file, false);
          if (zxingText) {
            this.handleDecoded(zxingText);
            return;
          }
        } catch {
          // Continue to next variant
        }
      }

      this.errorMsg.set(
        'Could not decode a QR code or barcode from that image. Ensure the bars/squares are in focus and uncropped, or type the code manually below.'
      );
    } catch {
      this.errorMsg.set(
        'Could not decode a QR code or barcode from that image. Ensure the bars/squares are in focus and uncropped, or type the code manually below.'
      );
    } finally {
      this.isProcessingFile.set(false);
      input.value = '';
    }
  }

  private async tryJsQr(imageData: ImageData): Promise<string | null> {
    try {
      const mod: any = await import('jsqr');
      const jsQR = mod.default || mod;
      const result = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (result?.data) {
        return String(result.data);
      }
    } catch {
      // Ignore jsQR failure
    }
    return null;
  }

  private async tryZxingDirect(imageData: ImageData): Promise<string | null> {
    try {
      const zxing: any = await import('@zxing/library');
      const hints = new Map();
      hints.set(zxing.DecodeHintType.TRY_HARDER, true);
      hints.set(zxing.DecodeHintType.POSSIBLE_FORMATS, [
        zxing.BarcodeFormat.QR_CODE,
        zxing.BarcodeFormat.CODE_128,
        zxing.BarcodeFormat.CODE_39,
        zxing.BarcodeFormat.CODE_93,
        zxing.BarcodeFormat.CODABAR,
        zxing.BarcodeFormat.EAN_13,
        zxing.BarcodeFormat.EAN_8,
        zxing.BarcodeFormat.ITF,
        zxing.BarcodeFormat.UPC_A,
        zxing.BarcodeFormat.UPC_E,
        zxing.BarcodeFormat.DATA_MATRIX,
        zxing.BarcodeFormat.AZTEC,
        zxing.BarcodeFormat.PDF_417,
      ]);

      const { width, height, data } = imageData;
      const luminances = new Uint8ClampedArray(width * height);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        luminances[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      }

      const source = new zxing.RGBLuminanceSource(luminances, width, height);
      const reader = new zxing.MultiFormatReader();
      reader.setHints(hints);

      for (const Binarizer of [zxing.HybridBinarizer, zxing.GlobalHistogramBinarizer]) {
        try {
          const bitmap = new zxing.BinaryBitmap(new Binarizer(source));
          const res = reader.decodeWithState(bitmap);
          if (res?.getText()) {
            return String(res.getText());
          }
        } catch {
          // Try next binarizer
        } finally {
          reader.reset();
        }
      }
    } catch {
      // Ignore ZXing direct error
    }
    return null;
  }

  private async tryNativeBarcodeDetector(blob: Blob): Promise<string | null> {
    const BD = (window as any).BarcodeDetector;
    if (!BD) return null;
    try {
      const detector = new BD({
        formats: [
          'qr_code',
          'code_128',
          'code_39',
          'code_93',
          'codabar',
          'ean_13',
          'ean_8',
          'itf',
          'upc_a',
          'upc_e',
          'data_matrix',
          'aztec',
          'pdf417',
        ],
      });
      const bitmap = await createImageBitmap(blob);
      const results = await detector.detect(bitmap);
      bitmap.close?.();
      if (Array.isArray(results) && results.length > 0 && results[0]?.rawValue) {
        return String(results[0].rawValue);
      }
    } catch {
      // Native detector not supported for requested formats
    }
    return null;
  }

  private async renderCanvasVariant(
    file: File,
    angleDeg: number,
    otsuBinarize: boolean
  ): Promise<{ file: File; dataUrl: string; imageData: ImageData } | null> {
    try {
      const bitmap = await createImageBitmap(file);
      const targetMax = 1200;
      const scale = Math.min(2.5, targetMax / Math.max(bitmap.width, bitmap.height));
      const drawW = Math.round(bitmap.width * scale);
      const drawH = Math.round(bitmap.height * scale);
      const pad = 48;

      const rotated = angleDeg === 90 || angleDeg === 270;
      const canvas = document.createElement('canvas');
      canvas.width = (rotated ? drawH : drawW) + pad * 2;
      canvas.height = (rotated ? drawW : drawH) + pad * 2;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        bitmap.close?.();
        return null;
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((angleDeg * Math.PI) / 180);
      ctx.drawImage(bitmap, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
      bitmap.close?.();

      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      if (otsuBinarize) {
        this.applyOtsuBinarization(imageData);
        ctx.putImageData(imageData, 0, 0);
      }

      const dataUrl = canvas.toDataURL('image/png');
      const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!pngBlob) return null;

      return {
        file: new File([pngBlob], `variant-${angleDeg}-${otsuBinarize ? 'bw' : 'orig'}.png`, { type: 'image/png' }),
        dataUrl,
        imageData,
      };
    } catch {
      return null;
    }
  }

  /**
   * Computes optimal grayscale threshold via Otsu's method and binarizes imageData in-place
   * to remove shadows and grey glare from barcode/QR photos.
   */
  private applyOtsuBinarization(imageData: ImageData): void {
    const data = imageData.data;
    const totalPixels = data.length / 4;
    const histogram = new Uint32Array(256);
    const luma = new Uint8Array(totalPixels);

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const y = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      luma[p] = y;
      histogram[y]++;
    }

    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * histogram[t];

    let sumB = 0;
    let wB = 0;
    let maxVariance = 0;
    let threshold = 128;

    for (let t = 0; t < 256; t++) {
      wB += histogram[t];
      if (wB === 0) continue;
      const wF = totalPixels - wB;
      if (wF === 0) break;

      sumB += t * histogram[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVariance) {
        maxVariance = between;
        threshold = t;
      }
    }

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const val = luma[p] > threshold ? 255 : 0;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }
  }

  submitManual(): void {
    const val = this.manualCode.trim();
    if (!val) return;
    this.handleDecoded(val);
  }

  private handleDecoded(text: string): void {
    void this.stopCamera().then(() => {
      this.scanned.emit(text);
    });
  }

  private async stopCamera(): Promise<void> {
    if (this.scannerInstance && this.isScanning) {
      this.isScanning = false;
      try {
        await this.scannerInstance.stop();
        this.scannerInstance.clear();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  close(): void {
    void this.stopCamera().then(() => {
      this.closed.emit();
    });
  }

  ngOnDestroy(): void {
    void this.stopCamera();
  }
}
