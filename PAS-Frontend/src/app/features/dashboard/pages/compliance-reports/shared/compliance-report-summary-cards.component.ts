import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type ReportSummaryTone = 'neutral' | 'success' | 'danger' | 'warning';

export interface ReportSummaryCard {
  readonly label: string;
  readonly value: number | string;
  readonly note?: string;
  readonly tone?: ReportSummaryTone;
}

@Component({
  selector: 'app-compliance-report-summary-cards',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="summary-cards-grid" role="region" aria-label="Report summary counts">
      @for (card of cards(); track card.label) {
        <div
          class="kpi-card"
          [class.tone-success]="card.tone === 'success'"
          [class.tone-danger]="card.tone === 'danger'"
          [class.tone-warning]="card.tone === 'warning'">
          <span class="kpi-label">{{ card.label }}</span>
          <strong class="kpi-value">{{ card.value }}</strong>
          @if (card.note) {
            <span class="kpi-note">{{ card.note }}</span>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .summary-cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
      gap: 1rem;
      margin-bottom: 1.5rem;
    }

    .kpi-card {
      background: var(--surface-card, #ffffff);
      border: 1.5px solid var(--surface-border, #e2e8f0);
      border-radius: 14px;
      padding: 1rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      box-shadow: var(--shadow-soft);
    }

    .kpi-label {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-color-muted, #64748b);
    }

    .kpi-value {
      font-size: 1.75rem;
      font-weight: 800;
      color: var(--primary-color, #6366f1);
      line-height: 1.15;
    }

    .kpi-note {
      font-size: 0.78rem;
      color: var(--text-color-muted, #64748b);
    }

    .kpi-card.tone-success .kpi-value {
      color: #16a34a;
    }

    .kpi-card.tone-danger .kpi-value {
      color: #dc2626;
    }

    .kpi-card.tone-warning .kpi-value {
      color: #d97706;
    }

    :host-context(.app-dark),
    :host-context(.dark-theme) {
      .kpi-card.tone-success .kpi-value {
        color: #4ade80;
      }

      .kpi-card.tone-danger .kpi-value {
        color: #f87171;
      }

      .kpi-card.tone-warning .kpi-value {
        color: #fbbf24;
      }
    }
  `,
})
export class ComplianceReportSummaryCardsComponent {
  readonly cards = input.required<readonly ReportSummaryCard[]>();
}
