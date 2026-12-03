import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

@Component({
  selector: 'app-compliance-report-pagination',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (totalCount() > 0) {
      <div class="pagination-bar">
        <span class="pagination-info">
          Showing {{ rangeStart() }}–{{ rangeEnd() }} of {{ totalCount() }}
          @if (totalPages() > 1) {
            · Page {{ currentPage() }} of {{ totalPages() }}
          }
        </span>

        @if (totalPages() > 1) {
          <div class="pagination-buttons">
            <button
              type="button"
              class="btn-page"
              [disabled]="!hasPreviousPage() || disabled()"
              (click)="pageChange.emit(currentPage() - 1)">
              <i class="bi bi-chevron-left" aria-hidden="true"></i> Previous
            </button>
            <button
              type="button"
              class="btn-page"
              [disabled]="!hasNextPage() || disabled()"
              (click)="pageChange.emit(currentPage() + 1)">
              Next <i class="bi bi-chevron-right" aria-hidden="true"></i>
            </button>
          </div>
        }
      </div>
    }
  `,
  styles: `
    .pagination-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-top: 1.25rem;
      padding: 0.85rem 1.2rem;
      background: var(--surface-card, #ffffff);
      border-radius: 12px;
      border: 1px solid var(--surface-border, #e2e8f0);
    }

    .pagination-info {
      font-size: 0.85rem;
      color: var(--text-color-muted, #64748b);
    }

    .pagination-buttons {
      display: flex;
      gap: 0.5rem;
    }

    .btn-page {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.4rem 0.8rem;
      border-radius: 8px;
      font-size: 0.82rem;
      font-weight: 600;
      background: var(--surface-section, #f8fafc);
      color: var(--text-color, #334155);
      border: 1px solid var(--surface-border, #cbd5e1);
      cursor: pointer;

      &:hover:not(:disabled) {
        border-color: var(--primary-color, #6366f1);
      }

      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    }
  `,
})
export class ComplianceReportPaginationComponent {
  readonly currentPage = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly totalCount = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly hasPreviousPage = input.required<boolean>();
  readonly hasNextPage = input.required<boolean>();
  readonly disabled = input<boolean>(false);

  readonly pageChange = output<number>();

  readonly rangeStart = computed(() =>
    this.totalCount() === 0 ? 0 : (this.currentPage() - 1) * this.pageSize() + 1,
  );
  readonly rangeEnd = computed(() =>
    Math.min(this.currentPage() * this.pageSize(), this.totalCount()),
  );
}
