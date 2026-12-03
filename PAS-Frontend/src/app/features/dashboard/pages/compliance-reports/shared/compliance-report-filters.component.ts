import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

export interface ReportStatusOption {
  readonly value: string;
  readonly label: string;
}

@Component({
  selector: 'app-compliance-report-filters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="filters-bar" role="search" aria-label="Report filters">
      @if (statusOptions().length > 0) {
        <div class="status-tabs" role="tablist" aria-label="Status filter">
          @for (option of statusOptions(); track option.value) {
            <button
              type="button"
              role="tab"
              class="tab-btn"
              [attr.aria-selected]="selectedStatus() === option.value"
              [class.active]="selectedStatus() === option.value"
              [disabled]="disabled()"
              (click)="statusChange.emit(option.value)">
              {{ option.label }}
            </button>
          }
        </div>
      }

      <div class="filter-inputs">
        <label class="date-field">
          <span class="field-label">From</span>
          <input
            type="date"
            class="filter-input"
            aria-label="From date"
            [value]="fromDate()"
            [disabled]="disabled()"
            (change)="onDateInput($event, 'from')" />
        </label>

        <label class="date-field">
          <span class="field-label">To</span>
          <input
            type="date"
            class="filter-input"
            aria-label="To date"
            [value]="toDate()"
            [disabled]="disabled()"
            (change)="onDateInput($event, 'to')" />
        </label>

        <div class="search-box">
          <i class="bi bi-search search-icon" aria-hidden="true"></i>
          <input
            type="text"
            class="search-input"
            [placeholder]="searchPlaceholder()"
            [attr.aria-label]="searchPlaceholder()"
            [value]="searchTerm()"
            [disabled]="disabled()"
            (input)="onSearchInput($event)" />
          @if (searchTerm()) {
            <button
              type="button"
              class="clear-search-btn"
              aria-label="Clear search"
              [disabled]="disabled()"
              (click)="searchChange.emit('')">
              <i class="bi bi-x-circle-fill" aria-hidden="true"></i>
            </button>
          }
        </div>

        @if (hasActiveFilters()) {
          <button
            type="button"
            class="btn-reset"
            [disabled]="disabled()"
            (click)="resetFilters.emit()">
            <i class="bi bi-x-circle" aria-hidden="true"></i> Reset
          </button>
        }
      </div>
    </div>

    @if (dateRangeInvalid()) {
      <p class="date-warning" role="alert">
        <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
        "From" date must be on or before "To" date.
      </p>
    }
  `,
  styles: `
    .filters-bar {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      flex-wrap: wrap;
      gap: 1rem;
      margin-bottom: 1.25rem;
    }

    .status-tabs {
      display: flex;
      flex-wrap: wrap;
      background: var(--surface-section, #f8fafc);
      padding: 0.3rem;
      border-radius: 10px;
      border: 1px solid var(--surface-border, #e2e8f0);
      gap: 0.25rem;
    }

    .tab-btn {
      background: none;
      border: none;
      padding: 0.45rem 0.95rem;
      border-radius: 7px;
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--text-color-muted, #64748b);
      cursor: pointer;
      transition: all 0.15s ease;

      &:hover:not(:disabled) {
        color: var(--text-color, #1e293b);
      }

      &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }

      &.active {
        background: var(--primary-color, #6366f1);
        color: #ffffff;
        box-shadow: 0 2px 6px var(--primary-shadow-color);
      }
    }

    .filter-inputs {
      display: flex;
      align-items: flex-end;
      flex-wrap: wrap;
      gap: 0.75rem;
      flex: 1;
      justify-content: flex-end;
    }

    .date-field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .field-label {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-color-muted, #64748b);
    }

    .filter-input {
      padding: 0.48rem 0.7rem;
      border: 1px solid var(--surface-border, #cbd5e1);
      border-radius: 8px;
      background: var(--surface-card, #ffffff);
      color: var(--text-color, #1e293b);
      font-size: 0.85rem;
      width: auto;

      &:focus {
        outline: none;
        border-color: var(--primary-color, #6366f1);
        box-shadow: 0 0 0 3px var(--primary-focus-ring);
      }
    }

    .search-box {
      position: relative;
      flex: 1 1 220px;
      max-width: 320px;
    }

    .search-icon {
      position: absolute;
      left: 0.8rem;
      top: 50%;
      transform: translateY(-50%);
      color: var(--text-color-muted, #64748b);
      font-size: 0.85rem;
      pointer-events: none;
    }

    .search-input {
      width: 100%;
      padding: 0.5rem 2.1rem 0.5rem 2.2rem;
      border: 1px solid var(--surface-border, #cbd5e1);
      border-radius: 8px;
      background: var(--surface-card, #ffffff);
      color: var(--text-color, #1e293b);
      font-size: 0.85rem;

      &:focus {
        outline: none;
        border-color: var(--primary-color, #6366f1);
        box-shadow: 0 0 0 3px var(--primary-focus-ring);
      }
    }

    .clear-search-btn {
      position: absolute;
      right: 0.55rem;
      top: 50%;
      transform: translateY(-50%);
      background: none;
      border: none;
      color: var(--text-color-muted, #64748b);
      cursor: pointer;
      padding: 0.15rem;
      display: inline-flex;
      align-items: center;
    }

    .btn-reset {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.5rem 0.85rem;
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
        opacity: 0.6;
        cursor: not-allowed;
      }
    }

    .date-warning {
      margin: -0.5rem 0 1rem 0;
      font-size: 0.84rem;
      font-weight: 600;
      color: #dc2626;
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }

    :host-context(.app-dark),
    :host-context(.dark-theme) {
      .filter-input,
      .search-input {
        background: var(--surface-card, #1e293b);
        color: var(--text-color, #f8fafc);
        border-color: var(--surface-border, #334155);
      }

      .filter-input {
        color-scheme: dark;
      }

      .date-warning {
        color: #f87171;
      }
    }
  `,
})
export class ComplianceReportFiltersComponent {
  readonly statusOptions = input<readonly ReportStatusOption[]>([]);
  readonly selectedStatus = input<string>('All');
  readonly fromDate = input<string>('');
  readonly toDate = input<string>('');
  readonly searchTerm = input<string>('');
  readonly searchPlaceholder = input<string>('Search...');
  readonly hasActiveFilters = input<boolean>(false);
  readonly dateRangeInvalid = input<boolean>(false);
  readonly disabled = input<boolean>(false);

  readonly statusChange = output<string>();
  readonly fromDateChange = output<string>();
  readonly toDateChange = output<string>();
  readonly searchChange = output<string>();
  readonly resetFilters = output<void>();

  onDateInput(event: Event, target: 'from' | 'to'): void {
    const value = (event.target as HTMLInputElement).value;
    if (target === 'from') {
      this.fromDateChange.emit(value);
    } else {
      this.toDateChange.emit(value);
    }
  }

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchChange.emit(value);
  }
}
