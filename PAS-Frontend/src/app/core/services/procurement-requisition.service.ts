import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiService } from './api.service';
import { ApiResponseModel } from '../models/api-response.model';
import { normalizeApiResponseModel, normalizePasListResponse } from '../utils/pas-api-json.util';

export interface ProcurementRequisitionItem {
  itemId: string;
  itemName: string;
  sku: string;
  unitOfMeasure: string;
  currentStock: number;
  minStock: number;
  requestedQty: number;
}

export interface ProcurementRequisitionRecord {
  id: string;
  requisitionNumber: string;
  companyName: string;
  companyEmail: string;
  contactPerson: string;
  urgency: string;
  notes: string;
  emailSubject: string;
  emailBody: string;
  status: string;
  emailSent: boolean;
  emailSentAt?: string;
  emailError?: string;
  aiReplyStatus?: string;
  aiReplyConfidence?: number;
  aiReplySummary?: string;
  aiEngine?: string;
  supplierReplyFrom?: string;
  supplierReplySubject?: string;
  supplierReplySnippet?: string;
  supplierReplyAt?: string;
  lastCheckedAt?: string;
  completedAt?: string;
  completedBy?: string;
  createdBy: string;
  createdAt: string;
  items: ProcurementRequisitionItem[];
}

export interface ReplyCheckSummaryDto {
  checkedCount: number;
  updatedCount: number;
  records: ProcurementRequisitionRecord[];
  message: string;
}

export interface CreateProcurementRequisitionPayload {
  companyName: string;
  companyEmail?: string;
  contactPerson?: string;
  urgency?: string;
  notes?: string;
  emailSubject?: string;
  emailBody?: string;
  items: ProcurementRequisitionItem[];
}

@Injectable({
  providedIn: 'root',
})
export class ProcurementRequisitionService {
  private readonly apiService = inject(ApiService);

  getAll(
    opts?: string | { companyName?: string; sentOnly?: boolean; status?: string },
  ): Observable<ApiResponseModel<ProcurementRequisitionRecord[]>> {
    const params: Record<string, string | boolean> = {};
    if (typeof opts === 'string') {
      if (opts.trim()) params['companyName'] = opts.trim();
    } else if (opts) {
      if (opts.companyName?.trim()) params['companyName'] = opts.companyName.trim();
      if (opts.sentOnly !== undefined) params['sentOnly'] = opts.sentOnly;
      if (opts.status?.trim()) params['status'] = opts.status.trim();
    }
    return this.apiService.get<unknown>('ProcurementRequisitions', Object.keys(params).length ? params : undefined).pipe(
      map((raw) => {
        const norm = normalizePasListResponse<ProcurementRequisitionRecord>(raw);
        return {
          success: norm.success,
          message: norm.message,
          data: norm.data,
          statusCode: norm.statusCode,
        } satisfies ApiResponseModel<ProcurementRequisitionRecord[]>;
      }),
    );
  }

  getById(id: string): Observable<ApiResponseModel<ProcurementRequisitionRecord>> {
    return this.apiService.get<unknown>(`ProcurementRequisitions/${encodeURIComponent(id)}`).pipe(
      map((raw) => normalizeApiResponseModel<ProcurementRequisitionRecord>(raw)),
    );
  }

  create(payload: CreateProcurementRequisitionPayload): Observable<ApiResponseModel<ProcurementRequisitionRecord>> {
    return this.apiService.post<unknown>('ProcurementRequisitions', payload).pipe(
      map((raw) => normalizeApiResponseModel<ProcurementRequisitionRecord>(raw)),
    );
  }

  sendEmail(
    id: string,
    payload: { companyEmail: string; subject: string; body: string },
  ): Observable<ApiResponseModel<{ sent: boolean; error?: string; mailtoUrl: string; record: ProcurementRequisitionRecord }>> {
    return this.apiService.post<unknown>(`ProcurementRequisitions/${encodeURIComponent(id)}/send-email`, payload).pipe(
      map((raw) => normalizeApiResponseModel<{ sent: boolean; error?: string; mailtoUrl: string; record: ProcurementRequisitionRecord }>(raw)),
    );
  }

  checkAllReplies(): Observable<ApiResponseModel<ReplyCheckSummaryDto>> {
    return this.apiService.post<unknown>('ProcurementRequisitions/check-replies', {}).pipe(
      map((raw) => normalizeApiResponseModel<ReplyCheckSummaryDto>(raw)),
    );
  }

  checkReply(
    id: string,
    manualReply?: { replyFrom?: string; replySubject?: string; replyBody?: string },
  ): Observable<ApiResponseModel<{ checkedCount: number; updatedCount: number; record?: ProcurementRequisitionRecord; records?: ProcurementRequisitionRecord[] }>> {
    return this.apiService
      .post<unknown>(`ProcurementRequisitions/${encodeURIComponent(id)}/check-reply`, manualReply ?? {})
      .pipe(
        map((raw) =>
          normalizeApiResponseModel<{
            checkedCount: number;
            updatedCount: number;
            record?: ProcurementRequisitionRecord;
            records?: ProcurementRequisitionRecord[];
          }>(raw),
        ),
      );
  }

  completeRequisition(id: string): Observable<ApiResponseModel<ProcurementRequisitionRecord>> {
    return this.apiService.post<unknown>(`ProcurementRequisitions/${encodeURIComponent(id)}/complete`, {}).pipe(
      map((raw) => normalizeApiResponseModel<ProcurementRequisitionRecord>(raw)),
    );
  }

  buildFormalLetterSubject(requisitionNumber: string, companyName: string): string {
    const ref = requisitionNumber || 'DRAFT';
    const company = companyName?.trim() || 'Supplier';
    return `Formal Purchase Requisition (${ref}) - ${company}`;
  }

  buildFormalLetterBody(opts: {
    requisitionNumber?: string;
    companyName: string;
    contactPerson?: string;
    notes?: string;
    senderName?: string;
    items: ProcurementRequisitionItem[];
  }): string {
    const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    const ref = opts.requisitionNumber || 'PENDING-REF';
    const company = opts.companyName?.trim() || 'Valued Supplier';
    const recipient = opts.contactPerson?.trim() || 'Procurement / Sales Department';
    const sender = opts.senderName?.trim() || 'System Administrator';

    const lines = [
      `Date: ${today}`,
      `Reference: ${ref}`,
      `To: ${recipient}`,
      `Company: ${company}`,
      '',
      `Subject: Formal Purchase Requisition & Low-Stock Replenishment Request (${ref})`,
      '',
      `Dear ${company} Team,`,
      '',
      'We are writing to submit a formal purchase requisition for the replenishment of low-stock items at our facility as detailed below:',
      '',
      ...opts.items.map(
        (it, idx) =>
          `${idx + 1}. ${it.itemName} (SKU: ${it.sku || 'N/A'}) — Requested Qty: ${it.requestedQty} ${it.unitOfMeasure || 'pcs'}`,
      ),
      '',
    ];

    if (opts.notes?.trim()) {
      lines.push(`Additional Instructions: ${opts.notes.trim()}`, '');
    }

    lines.push(
      'Kindly confirm item availability, unit pricing, and earliest delivery timeline by replying to this letter.',
      '',
      'Sincerely,',
      sender,
      'Property & Asset Management System (PAS)',
    );

    return lines.join('\n');
  }

  async downloadCompanyPdf(record: {
    requisitionNumber?: string;
    companyName: string;
    companyEmail?: string;
    contactPerson?: string;
    urgency?: string;
    createdAt?: string;
    createdBy?: string;
    emailSubject?: string;
    emailBody: string;
    items: ProcurementRequisitionItem[];
  }): Promise<void> {
    const { jsPDF } = await import('jspdf');
    const autoTable = (await import('jspdf-autotable')).default;

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 16;

    // Header banner
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 30, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text('FORMAL PURCHASE REQUISITION LETTER', margin, 14);
    doc.setFontSize(10);
    doc.setTextColor(203, 213, 225);
    doc.text(
      `Company: ${record.companyName}   |   Ref: ${record.requisitionNumber || 'N/A'}`,
      margin,
      22,
    );

    // Metadata block
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(10);
    let y = 40;
    const createdStr = record.createdAt
      ? new Date(record.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
      : new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    doc.text(`Date: ${createdStr}`, margin, y);
    doc.text(`Urgency: ${(record.urgency || 'normal').toUpperCase()}`, pageWidth - margin - 45, y);
    y += 6;
    doc.text(`Company Name: ${record.companyName}`, margin, y);
    y += 6;
    if (record.contactPerson) {
      doc.text(`Attention: ${record.contactPerson}`, margin, y);
      y += 6;
    }
    if (record.companyEmail) {
      doc.text(`Company Email: ${record.companyEmail}`, margin, y);
      y += 6;
    }
    if (record.emailSubject) {
      doc.setFontSize(10);
      doc.text(`Subject: ${record.emailSubject}`, margin, y);
      y += 8;
    }

    // Items table
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['#', 'Item Name', 'SKU', 'Unit', 'Current Stock', 'Min Level', 'Order Qty']],
      body: record.items.map((it, i) => [
        String(i + 1),
        it.itemName,
        it.sku || '—',
        it.unitOfMeasure || 'pcs',
        String(it.currentStock ?? 0),
        String(it.minStock ?? 0),
        String(it.requestedQty),
      ]),
      styles: { fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [30, 64, 175], textColor: 255 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });

    const finalY = ((doc as any).lastAutoTable?.finalY ?? y + 30) + 10;
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    const wrapped = doc.splitTextToSize(record.emailBody || '', pageWidth - margin * 2);
    let textY = finalY;
    const pageHeight = doc.internal.pageSize.getHeight();
    for (const line of wrapped) {
      if (textY > pageHeight - 16) {
        doc.addPage();
        textY = 18;
      }
      doc.text(String(line), margin, textY);
      textY += 5.2;
    }

    const safeCompany = (record.companyName || 'company')
      .trim()
      .replace(/[^a-z0-9-_]+/gi, '_')
      .replace(/^_+|_+$/g, '');
    const refPart = (record.requisitionNumber || 'requisition').replace(/[^a-z0-9-_]+/gi, '_');
    doc.save(`${safeCompany}_${refPart}.pdf`);
  }
}
