import { Component, DestroyRef, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, forkJoin, of, timer } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';
import {
  DocumentAttachmentDto,
  DocumentClassification,
  DocumentStatus,
  DocumentSummaryDto,
  DocumentsService,
  GetDocumentsParams,
} from '../../../../core/services/documents.service';
import { AuthService } from '../../../../core/services/auth.service';
import { PropertiesService } from '../../../../core/services/properties.service';
import { InspectionsService } from '../../../../core/services/inspections.service';
import { DisposalService } from '../../../../core/services/disposal.service';
import { ReceivingNotesService } from '../../../../core/services/receiving-notes.service';
import { RequisitionsService } from '../../../../core/services/requisitions.service';

interface EntityOption {
  id: string;
  label: string;
}

export const DOCUMENT_CATEGORIES = [
  'InspectionReport',
  'DisposalMinutes',
  'CommitteeMinutes',
  'PurchaseOrder',
  'Invoice',
  'ReceivingNote',
  'IssueVoucher',
  'ReturnNote',
  'TransferNote',
  'PropertyTag',
  'AnnualInventory',
  'AuditEvidence',
  'ComplianceCertificate',
  'Other',
] as const;

export const LINKABLE_MODULES = [
  { value: 'General', label: 'General (no link)' },
  { value: 'ComplianceAudit', label: 'Compliance Audit (Reference ID)' },
  { value: 'Property', label: 'Property / Asset' },
  { value: 'InspectionLog', label: 'Inspection Record' },
  { value: 'DisposalRecord', label: 'Disposal Record' },
  { value: 'ReceivingNote', label: 'Receiving Note (GRN)' },
  { value: 'ServiceRequest', label: 'Service Request' },
] as const;

@Component({
  selector: 'app-documents',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './documents.component.html',
  styleUrls: ['./documents.component.scss'],
})
export class DocumentsComponent implements OnInit, OnDestroy {
  private readonly documentsService = inject(DocumentsService);
  private readonly authService = inject(AuthService);
  private readonly propertiesService = inject(PropertiesService);
  private readonly inspectionsService = inject(InspectionsService);
  private readonly disposalService = inject(DisposalService);
  private readonly receivingNotesService = inject(ReceivingNotesService);
  private readonly requisitionsService = inject(RequisitionsService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);

  readonly categories = DOCUMENT_CATEGORIES;
  readonly linkableModules = LINKABLE_MODULES;
  readonly statusTabs = ['All', 'Pending Review', 'Verified', 'Expiring Soon', 'Expired', 'Archived'] as const;
  readonly classifications: readonly DocumentClassification[] = ['Internal', 'Confidential', 'Public'];

  // Repository state
  readonly documents = signal<DocumentAttachmentDto[]>([]);
  readonly summary = signal<DocumentSummaryDto | null>(null);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  // Filters & pagination
  readonly activeStatus = signal<string>('All');
  readonly selectedCategory = signal<string>('All');
  readonly selectedEntityName = signal<string>('All');
  readonly selectedClassification = signal<string>('All');
  readonly searchTerm = signal<string>('');
  readonly currentPage = signal<number>(1);
  readonly pageSize = signal<number>(12);
  readonly totalCount = signal<number>(0);
  readonly totalPages = signal<number>(0);
  readonly hasPreviousPage = signal<boolean>(false);
  readonly hasNextPage = signal<boolean>(false);

  // Inline toast notification
  readonly notification = signal<{ type: 'success' | 'error'; message: string } | null>(null);
  private notificationTimer?: ReturnType<typeof setTimeout>;

  // Upload modal state
  readonly showUploadModal = signal<boolean>(false);
  readonly uploadFile = signal<File | null>(null);
  readonly uploadTitle = signal<string>('');
  readonly uploadCategory = signal<string>('Other');
  readonly uploadClassification = signal<DocumentClassification>('Internal');
  readonly uploadExpiryDate = signal<string>('');
  readonly uploadEntityName = signal<string>('General');
  readonly uploadEntityId = signal<string>('');
  readonly uploadEntityRef = signal<string>('');
  readonly uploadDescription = signal<string>('');
  readonly uploadSubmitting = signal<boolean>(false);
  readonly uploadError = signal<string | null>(null);
  readonly dragOver = signal<boolean>(false);

  // Entity lookup options for upload modal
  readonly entityOptions = signal<EntityOption[]>([]);
  readonly entityOptionsLoading = signal<boolean>(false);

  readonly canSubmitUpload = computed(() => {
    if (!this.uploadFile()) return false;
    const entityName = this.uploadEntityName();
    if (entityName === 'General') return true;
    if (entityName === 'ComplianceAudit') return this.uploadEntityRef().trim().length > 0;
    return !this.entityOptionsLoading() && this.uploadEntityId().trim().length > 0;
  });

  // Preview & Details modal state
  readonly activeViewDoc = signal<DocumentAttachmentDto | null>(null);
  readonly detailLoading = signal<boolean>(false);
  readonly previewLoading = signal<boolean>(false);
  readonly previewError = signal<string | null>(null);
  readonly previewType = signal<'pdf' | 'image' | 'unsupported' | null>(null);
  readonly safePreviewUrl = signal<SafeResourceUrl | null>(null);
  private rawObjectUrl: string | null = null;

  // Status / Delete actions inside modal
  readonly statusRemarks = signal<string>('');
  readonly actionSubmitting = signal<boolean>(false);
  readonly actionError = signal<string | null>(null);
  readonly confirmDelete = signal<boolean>(false);
  readonly downloadingDocId = signal<string | null>(null);

  // Permission checks (mirroring backend DefaultPermissions + Admin bypass)
  readonly isAdmin = computed(() => this.authService.hasAnyRole(['Admin', 'Super Admin']));
  readonly canUpload = computed(() => this.isAdmin() || this.authService.hasPermission('Documents.Upload'));
  readonly canDownload = computed(() => this.isAdmin() || this.authService.hasPermission('Documents.Download'));
  readonly canVerify = computed(() => this.isAdmin() || this.authService.hasPermission('Documents.Verify'));
  readonly canArchive = computed(() => this.isAdmin() || this.authService.hasPermission('Documents.Archive'));
  readonly canDelete = computed(() => this.isAdmin() || this.authService.hasPermission('Documents.Delete'));

  // Reactive search & load pipeline
  private readonly searchAction$ = new Subject<{ term: string; immediate: boolean }>();
  private lastExecutedSearch = '';
  private readonly loadTrigger$ = new Subject<GetDocumentsParams>();

  ngOnInit(): void {
    this.activeStatus.set('All');
    this.setupReactivePipeline();
    this.refreshAll();
  }

  ngOnDestroy(): void {
    this.revokeObjectUrl();
    if (this.notificationTimer) {
      clearTimeout(this.notificationTimer);
    }
  }

  private setupReactivePipeline(): void {
    this.searchAction$
      .pipe(
        switchMap(({ term, immediate }) =>
          immediate ? of(term) : timer(300).pipe(map(() => term))
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((term) => {
        if (term !== this.lastExecutedSearch) {
          this.lastExecutedSearch = term;
          this.searchTerm.set(term);
          this.currentPage.set(1);
          this.triggerLoad();
        }
      });

    this.loadTrigger$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap((params) =>
          this.documentsService.getAll(params).pipe(
            catchError((err) => {
              this.error.set(this.extractErrorMessage(err, 'Failed to load compliance documents.'));
              this.documents.set([]);
              this.totalCount.set(0);
              this.totalPages.set(0);
              this.hasPreviousPage.set(false);
              this.hasNextPage.set(false);
              this.loading.set(false);
              return of(null);
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((res) => {
        if (res && res.success && res.data) {
          this.documents.set(res.data.items || []);
          this.totalCount.set(res.data.totalCount || 0);
          this.totalPages.set(res.data.totalPages || 0);
          this.hasPreviousPage.set(res.data.hasPreviousPage || false);
          this.hasNextPage.set(res.data.hasNextPage || false);
          this.error.set(null);
        } else if (res !== null) {
          this.error.set(res.message || 'Failed to load compliance documents.');
          this.documents.set([]);
        }
        this.loading.set(false);
      });
  }

  refreshAll(): void {
    this.loadSummary();
    this.triggerLoad();
  }

  loadSummary(): void {
    this.documentsService
      .getSummary()
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((res) => {
        if (res && res.success && res.data) {
          this.summary.set(res.data);
        }
      });
  }

  triggerLoad(): void {
    this.loadTrigger$.next({
      searchTerm: this.searchTerm().trim() || undefined,
      category: this.selectedCategory() !== 'All' ? this.selectedCategory() : undefined,
      entityName: this.selectedEntityName() !== 'All' ? this.selectedEntityName() : undefined,
      status: this.activeStatus() !== 'All' ? this.activeStatus() : undefined,
      classification: this.selectedClassification() !== 'All' ? this.selectedClassification() : undefined,
      pageNumber: this.currentPage(),
      pageSize: this.pageSize(),
    });
  }

  onStatusTab(status: string): void {
    if (this.activeStatus() === status) return;
    this.activeStatus.set(status);
    this.currentPage.set(1);
    this.triggerLoad();
  }

  onFilterChange(): void {
    this.currentPage.set(1);
    this.triggerLoad();
  }

  onSearch(e: Event): void {
    const value = (e.target as HTMLInputElement).value;
    this.searchTerm.set(value);
    this.searchAction$.next({ term: value, immediate: false });
  }

  clearSearch(): void {
    this.searchTerm.set('');
    this.searchAction$.next({ term: '', immediate: true });
  }

  resetFilters(): void {
    this.activeStatus.set('All');
    this.selectedCategory.set('All');
    this.selectedEntityName.set('All');
    this.selectedClassification.set('All');
    this.searchTerm.set('');
    this.lastExecutedSearch = '';
    this.currentPage.set(1);
    this.triggerLoad();
  }

  hasActiveFilters(): boolean {
    return (
      this.activeStatus() !== 'All' ||
      this.selectedCategory() !== 'All' ||
      this.selectedEntityName() !== 'All' ||
      this.selectedClassification() !== 'All' ||
      this.searchTerm().trim().length > 0
    );
  }

  goToPage(page: number): void {
    if (page < 1 || (this.totalPages() > 0 && page > this.totalPages())) return;
    this.currentPage.set(page);
    this.triggerLoad();
  }

  // ==================== UPLOAD MODAL ====================

  openUploadModal(): void {
    this.uploadFile.set(null);
    this.uploadTitle.set('');
    this.uploadCategory.set('AuditEvidence');
    this.uploadClassification.set('Internal');
    this.uploadExpiryDate.set('');
    this.uploadEntityName.set('General');
    this.uploadEntityId.set('');
    this.uploadEntityRef.set('');
    this.uploadDescription.set('');
    this.uploadError.set(null);
    this.uploadSubmitting.set(false);
    this.entityOptions.set([]);
    this.showUploadModal.set(true);
  }

  closeUploadModal(): void {
    if (this.uploadSubmitting()) return;
    this.showUploadModal.set(false);
    this.uploadError.set(null);
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.selectFile(input.files[0]);
    }
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(true);
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
    if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
      this.selectFile(event.dataTransfer.files[0]);
    }
  }

  private selectFile(file: File): void {
    const maxBytes = 10 * 1024 * 1024;
    if (file.size === 0) {
      this.uploadError.set('Selected file is empty.');
      return;
    }
    if (file.size > maxBytes) {
      this.uploadError.set('File exceeds the 10 MB maximum upload limit.');
      return;
    }
    this.uploadError.set(null);
    this.uploadFile.set(file);
    if (!this.uploadTitle().trim()) {
      this.uploadTitle.set(this.stripExtension(file.name));
    }
  }

  onUploadEntityTypeChange(entityName: string): void {
    this.uploadEntityName.set(entityName);
    this.uploadEntityId.set('');
    this.uploadEntityRef.set('');
    this.entityOptions.set([]);

    if (entityName === 'Property') {
      this.loadPropertyOptions();
    } else if (entityName === 'InspectionLog') {
      this.loadInspectionOptions();
    } else if (entityName === 'DisposalRecord') {
      this.loadDisposalOptions();
    } else if (entityName === 'ReceivingNote') {
      this.loadReceivingNoteOptions();
    } else if (entityName === 'ServiceRequest') {
      this.loadServiceRequestOptions();
    }
  }

  getEmptyModuleMessage(entityName: string): string {
    switch (entityName) {
      case 'Property':
        return 'No property records available. Create one first, or choose General (no link).';
      case 'InspectionLog':
        return 'No inspection records available. Create one first, or choose General (no link).';
      case 'DisposalRecord':
        return 'No disposal records available. Create one first, or choose General (no link).';
      case 'ReceivingNote':
        return 'No receiving note records available. Create one first, or choose General (no link).';
      case 'ServiceRequest':
        return 'No service request records available. Create one first, or choose General (no link).';
      default:
        return 'No records available. Create one first, or choose General (no link).';
    }
  }

  private loadPropertyOptions(): void {
    this.entityOptionsLoading.set(true);
    this.propertiesService
      .getAll({ pageNumber: 1, pageSize: 50 })
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.entityOptionsLoading.set(false);
        const raw = res?.data as unknown;
        const items = Array.isArray(raw) ? raw : ((raw as { items?: any[] })?.items ?? []);
        this.entityOptions.set(
          items.map((p: any) => {
            const ref = p.tagNumber ? `${p.tagNumber} — ` : '';
            const title = p.name || 'Property';
            const date = this.formatEastAfricaDate(p.purchaseDate);
            const meta = p.locationName || p.propertyTypeName || 'Asset';
            return {
              id: p.id,
              label: `${ref}${title} (${date} • ${meta})`,
            };
          })
        );
      });
  }

  private loadInspectionOptions(): void {
    this.entityOptionsLoading.set(true);
    this.inspectionsService
      .getAll({ pageNumber: 1, pageSize: 50 })
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.entityOptionsLoading.set(false);
        const items = res?.data?.items ?? [];
        this.entityOptions.set(
          items.map((i) => {
            const ref = `INS-${i.id.slice(0, 8).toUpperCase()}`;
            const source = i.grnNumber || i.supplierName || 'QA Inspection';
            const date = this.formatEastAfricaDate(i.inspectionDate);
            const status = i.status || (i.isPassed ? 'Passed' : 'Failed');
            return {
              id: i.id,
              label: `${ref} — ${source} (${date} • ${status})`,
            };
          })
        );
      });
  }

  private loadDisposalOptions(): void {
    this.entityOptionsLoading.set(true);
    this.disposalService
      .getAll({ pageNumber: 1, pageSize: 50 })
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.entityOptionsLoading.set(false);
        const items = res?.data?.items ?? [];
        this.entityOptions.set(
          items.map((d) => {
            const name = d.itemName || 'Disposal';
            const sku = d.sku ? ` (${d.sku})` : '';
            const date = this.formatEastAfricaDate(d.disposalDate);
            return {
              id: d.id,
              label: `${name}${sku} (${date} • ${d.status})`,
            };
          })
        );
      });
  }

  private loadReceivingNoteOptions(): void {
    this.entityOptionsLoading.set(true);
    this.receivingNotesService
      .getAll({ pageNumber: 1, pageSize: 50 })
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.entityOptionsLoading.set(false);
        const items = res?.data?.items ?? [];
        this.entityOptions.set(
          items.map((r) => {
            const ref = r.grnNumber || `GRN-${r.id.slice(0, 8).toUpperCase()}`;
            const supplier = r.supplierName || 'Supplier';
            const date = this.formatEastAfricaDate(r.receivedDate);
            const status = r.status || 'Pending';
            return {
              id: r.id,
              label: `${ref} — ${supplier} (${date} • ${status})`,
            };
          })
        );
      });
  }

  private loadServiceRequestOptions(): void {
    this.entityOptionsLoading.set(true);
    this.requisitionsService
      .getAllServiceRequests({ pageNumber: 1, pageSize: 50 })
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.entityOptionsLoading.set(false);
        const raw = res?.data as unknown;
        const items = Array.isArray(raw) ? raw : ((raw as { items?: any[] })?.items ?? []);
        this.entityOptions.set(
          items.map((sr: any) => {
            const ref = sr.requestNumber || `SR-${String(sr.id).slice(0, 8).toUpperCase()}`;
            const item = sr.itemName || 'Service Request';
            const date = this.formatEastAfricaDate(sr.requestDate);
            const status = sr.status || 'Pending';
            return {
              id: sr.id,
              label: `${ref} — ${item} (${date} • ${status})`,
            };
          })
        );
      });
  }

  submitUpload(): void {
    const file = this.uploadFile();
    if (!file) {
      this.uploadError.set('Please select a file to upload.');
      return;
    }

    const entityName = this.uploadEntityName();
    const entityId = this.uploadEntityId().trim();
    const entityRef = this.uploadEntityRef().trim();

    if (entityName === 'ComplianceAudit' && !entityRef) {
      this.uploadError.set('Please enter an Audit Reference ID (e.g., AUD-2026-001).');
      return;
    }

    if (entityName !== 'General' && entityName !== 'ComplianceAudit' && !entityId) {
      this.uploadError.set(
        this.entityOptions().length === 0
          ? this.getEmptyModuleMessage(entityName)
          : `Please select a linked ${entityName} record from the dropdown.`
      );
      return;
    }

    this.uploadSubmitting.set(true);
    this.uploadError.set(null);

    this.documentsService
      .upload({
        file,
        relatedEntityName: entityName,
        relatedEntityId: entityId || undefined,
        relatedEntityReference: entityRef || undefined,
        title: this.uploadTitle().trim() || undefined,
        category: this.uploadCategory(),
        classification: this.uploadClassification(),
        description: this.uploadDescription().trim() || undefined,
        expiryDate: this.uploadExpiryDate() || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.uploadSubmitting.set(false);
          if (res && res.success) {
            this.showUploadModal.set(false);
            this.activeStatus.set('All');
            this.currentPage.set(1);
            this.showToast('success', 'Compliance document uploaded and logged to Audit Trail.');
            this.refreshAll();
          } else {
            this.uploadError.set(res?.message || 'Upload failed.');
          }
        },
        error: (err) => {
          this.uploadSubmitting.set(false);
          this.uploadError.set(this.extractErrorMessage(err, 'Failed to upload document.'));
        },
      });
  }

  // ==================== PREVIEW & DETAILS MODAL ====================

  onView(doc: DocumentAttachmentDto): void {
    this.revokeObjectUrl();
    this.activeViewDoc.set(doc);
    this.detailLoading.set(true);
    this.previewLoading.set(true);
    this.previewError.set(null);
    this.previewType.set(null);
    this.safePreviewUrl.set(null);
    this.statusRemarks.set('');
    this.actionError.set(null);
    this.confirmDelete.set(false);

    const isPdf = this.isPdfDoc(doc);
    const isImage = this.isImageDoc(doc);

    forkJoin({
      detail: this.documentsService.getById(doc.id).pipe(catchError(() => of(null))),
      blob: (isPdf || isImage) && this.canDownload()
        ? this.documentsService.download(doc.id, true).pipe(
            catchError((err) => {
              this.previewError.set(this.extractErrorMessage(err, 'Unable to load document preview.'));
              return of(null);
            })
          )
        : of(null),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ detail, blob }) => {
        if (!this.activeViewDoc() || this.activeViewDoc()?.id !== doc.id) {
          return;
        }

        if (detail && detail.success && detail.data) {
          this.activeViewDoc.set(detail.data);
        }
        this.detailLoading.set(false);

        if (blob) {
          const typedBlob = new Blob([blob], { type: doc.contentType || blob.type });
          this.rawObjectUrl = URL.createObjectURL(typedBlob);
          this.safePreviewUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.rawObjectUrl));
          this.previewType.set(isPdf ? 'pdf' : 'image');
        } else if (!isPdf && !isImage) {
          this.previewType.set('unsupported');
        }

        this.previewLoading.set(false);
      });
  }

  closeViewModal(): void {
    this.revokeObjectUrl();
    this.activeViewDoc.set(null);
    this.previewError.set(null);
    this.actionError.set(null);
    this.confirmDelete.set(false);
  }

  onDownload(doc: DocumentAttachmentDto): void {
    if (this.downloadingDocId()) return;

    this.downloadingDocId.set(doc.id);
    this.documentsService
      .download(doc.id, false)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          this.downloadingDocId.set(null);
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = doc.fileName;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
          this.showToast('success', `Downloaded ${doc.fileName}`);
        },
        error: (err) => {
          this.downloadingDocId.set(null);
          this.showToast('error', this.extractErrorMessage(err, 'Failed to download document.'));
        },
      });
  }

  updateStatus(doc: DocumentAttachmentDto, newStatus: DocumentStatus): void {
    if (this.actionSubmitting()) return;
    this.actionSubmitting.set(true);
    this.actionError.set(null);

    this.documentsService
      .updateStatus(doc.id, {
        status: newStatus,
        remarks: this.statusRemarks().trim() || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.actionSubmitting.set(false);
          if (res && res.success) {
            this.showToast('success', `Document marked as ${newStatus}.`);
            this.statusRemarks.set('');
            if (this.activeViewDoc()?.id === doc.id) {
              this.activeViewDoc.set({ ...doc, status: newStatus });
            }
            this.refreshAll();
          } else {
            this.actionError.set(res?.message || `Failed to update status to ${newStatus}.`);
          }
        },
        error: (err) => {
          this.actionSubmitting.set(false);
          this.actionError.set(this.extractErrorMessage(err, `Failed to mark document as ${newStatus}.`));
        },
      });
  }

  deleteDocument(doc: DocumentAttachmentDto): void {
    if (this.actionSubmitting()) return;
    this.actionSubmitting.set(true);
    this.actionError.set(null);

    this.documentsService
      .delete(doc.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.actionSubmitting.set(false);
          if (res && res.success) {
            this.closeViewModal();
            this.showToast('success', `Document "${doc.title || doc.fileName}" soft-deleted.`);
            this.refreshAll();
          } else {
            this.actionError.set(res?.message || 'Failed to delete document.');
          }
        },
        error: (err) => {
          this.actionSubmitting.set(false);
          this.actionError.set(this.extractErrorMessage(err, 'Failed to delete document.'));
        },
      });
  }

  // ==================== HELPERS ====================

  private revokeObjectUrl(): void {
    if (this.rawObjectUrl) {
      URL.revokeObjectURL(this.rawObjectUrl);
      this.rawObjectUrl = null;
    }
    this.safePreviewUrl.set(null);
  }

  private isPdfDoc(doc: DocumentAttachmentDto): boolean {
    return (
      doc.contentType?.toLowerCase().includes('pdf') ||
      doc.fileName?.toLowerCase().endsWith('.pdf')
    );
  }

  private isImageDoc(doc: DocumentAttachmentDto): boolean {
    return (
      doc.contentType?.toLowerCase().startsWith('image/') ||
      /\.(png|jpe?g|gif|bmp|webp)$/i.test(doc.fileName || '')
    );
  }

  getFileIcon(doc: DocumentAttachmentDto): string {
    const name = (doc.fileName || '').toLowerCase();
    if (name.endsWith('.pdf')) return 'bi-file-earmark-pdf-fill icon-pdf';
    if (/\.(xlsx?|csv)$/.test(name)) return 'bi-file-earmark-excel-fill icon-excel';
    if (/\.(docx?|rtf)$/.test(name)) return 'bi-file-earmark-word-fill icon-word';
    if (/\.(png|jpe?g|gif|bmp)$/.test(name)) return 'bi-file-earmark-image-fill icon-image';
    return 'bi-file-earmark-text-fill icon-default';
  }

  getFileExtension(fileName: string): string {
    const idx = fileName.lastIndexOf('.');
    return idx >= 0 ? fileName.slice(idx + 1).toUpperCase() : 'FILE';
  }

  stripExtension(fileName: string): string {
    return fileName.replace(/\.[^/.]+$/, '');
  }

  formatFileSize(bytes?: number | null): string {
    if (!bytes || bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  formatCategory(category?: string | null): string {
    if (!category) return 'Other';
    return category.replace(/([a-z])([A-Z])/g, '$1 $2');
  }

  formatEntityLink(doc: DocumentAttachmentDto): string {
    if (doc.relatedEntityName === 'General') {
      return 'General (No Link)';
    }
    if (doc.relatedEntityReference) {
      return `${doc.relatedEntityName}: ${doc.relatedEntityReference}`;
    }
    if (doc.relatedEntityId && doc.relatedEntityId !== '00000000-0000-0000-0000-000000000000') {
      return `${doc.relatedEntityName} (${doc.relatedEntityId.slice(0, 8).toUpperCase()})`;
    }
    return doc.relatedEntityName;
  }

  formatEastAfricaDate(value?: string | null): string {
    if (!value) return '—';
    try {
      const str = String(value).trim();
      const iso =
        str.endsWith('Z') || str.includes('+') || (str.includes('T') && str.lastIndexOf('-') > 10)
          ? str
          : `${str}Z`;
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return str;
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Nairobi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    } catch {
      return String(value);
    }
  }

  private showToast(type: 'success' | 'error', message: string): void {
    if (this.notificationTimer) {
      clearTimeout(this.notificationTimer);
    }
    this.notification.set({ type, message });
    this.notificationTimer = setTimeout(() => {
      this.notification.set(null);
    }, 4500);
  }

  dismissNotification(): void {
    this.notification.set(null);
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      const status = typeof e['status'] === 'number' ? e['status'] : undefined;
      if (status === 401) return 'Session expired. Please log in again.';
      if (status === 403) return 'You do not have permission to perform this document action.';
      if (status === 0) return 'Unable to connect to the server. Please check your connection.';
      if (status === 404) return 'The requested document was not found.';

      const rawBody = e['error'];
      if (typeof rawBody === 'string' && rawBody.trim() && !rawBody.startsWith('Http failure')) {
        return rawBody.trim();
      }

      const body = rawBody as Record<string, unknown> | undefined;
      if (body && typeof body === 'object') {
        const errorsField = body['Errors'] ?? body['errors'];
        if (Array.isArray(errorsField) && errorsField.length > 0) {
          return errorsField.map((item) => String(item)).join(' ');
        }
        if (errorsField && typeof errorsField === 'object') {
          const dictMessages = Object.values(errorsField as Record<string, unknown>)
            .flatMap((val) => (Array.isArray(val) ? val : [val]))
            .map((val) => String(val).trim())
            .filter(Boolean);
          if (dictMessages.length > 0) {
            return dictMessages.join(' ');
          }
        }
        const msgField = body['Message'] ?? body['message'] ?? body['title'];
        if (typeof msgField === 'string' && msgField.trim()) {
          return msgField.trim();
        }
      }
    }
    return fallback;
  }
}
