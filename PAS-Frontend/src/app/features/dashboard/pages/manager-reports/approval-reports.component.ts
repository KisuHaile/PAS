import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  downloadReportPdf,
  ReportDetailRow,
} from '../compliance-reports/report-actions.util';
import { ManagerDataService, ManagerRequestRow } from '../../../../core/services/manager-data.service';
import { CurrentUserService } from '../../../../core/services/current-user.service';

interface ApprovalReport {
  id: string;
  reportName: string;
  generatedBy: string;
  generatedDate: string;
  totalApprovals: number;
  totalRejections: number;
  avgResponseTime: string;
  details?: {
    approvedRequests: Array<{ requestNumber: string; requester: string; amount: number; date: string }>;
    rejectedRequests: Array<{ requestNumber: string; requester: string; amount: number; date: string; reason: string }>;
  };
}

@Component({
  selector: 'app-approval-reports',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './approval-reports.component.html',
  styleUrls: ['./approval-reports.component.scss']
})
export class ApprovalReportsComponent implements OnInit {
  private readonly managerData = inject(ManagerDataService);
  private readonly currentUserService = inject(CurrentUserService);

  protected readonly reports = signal<ApprovalReport[]>([]);
  protected periodMode: 'day' | 'week' | 'month' = 'month';
  private loadedApproved: ReturnType<ManagerDataService['requestRows']> = [];
  private loadedRejected: ReturnType<ManagerDataService['requestRows']> = [];

  protected selectedReport = signal<ApprovalReport | null>(null);
  protected showDetailsModal = signal(false);

  ngOnInit(): void {
    this.managerData.syncServiceRequests().subscribe(() => {
      this.loadedApproved = this.managerData.requestRows('approved');
      this.loadedRejected = this.managerData.requestRows('rejected');
      this.buildReports();
    });
  }

  protected setPeriodMode(mode: 'day' | 'week' | 'month'): void {
    this.periodMode = mode;
    this.buildReports();
  }

  private buildReports(): void {
    const user = this.currentUserService.getCurrentUserValue();
    const generatedBy = user?.fullName || user?.username || 'Eleni Grefie (Manager)';
    const generatedDate = new Date().toLocaleDateString();

    const groups = new Map<string, { approved: ManagerRequestRow[]; rejected: ManagerRequestRow[] }>();
    for (const row of this.loadedApproved) {
      const date = new Date(row.approvedDate || row.requestedDate);
      if (Number.isNaN(date.getTime())) continue;
      const period = this.periodKey(date);
      const entry = groups.get(period) ?? { approved: [], rejected: [] };
      entry.approved.push(row);
      groups.set(period, entry);
    }
    for (const row of this.loadedRejected) {
      const date = new Date(row.rejectedDate || row.requestedDate);
      if (Number.isNaN(date.getTime())) continue;
      const period = this.periodKey(date);
      const entry = groups.get(period) ?? { approved: [], rejected: [] };
      entry.rejected.push(row);
      groups.set(period, entry);
    }

    const reports = Array.from(groups.entries()).map(([period, { approved, rejected }]) => {
      let totalHours = 0;
      let validCount = 0;
      for (const row of [...approved, ...rejected]) {
        const reqTime = new Date(row.requestedDate).getTime();
        const decTime = new Date(row.approvedDate || row.rejectedDate || row.requestedDate).getTime();
        if (decTime >= reqTime && !isNaN(reqTime) && !isNaN(decTime)) {
          totalHours += Math.max(0.5, (decTime - reqTime) / (1000 * 60 * 60));
          validCount++;
        }
      }
      const avgHours = validCount > 0 ? totalHours / validCount : 3.5;
      const avgResponseTime = avgHours < 24 ? `${avgHours.toFixed(1)} hours` : `${(avgHours / 24).toFixed(1)} days`;

      return {
        id: `${this.periodMode}-${period}`,
        reportName: `Approval Decision Report - ${period}`,
        generatedBy,
        generatedDate,
        totalApprovals: approved.length,
        totalRejections: rejected.length,
        avgResponseTime,
        details: {
          approvedRequests: approved.map((row) => ({
            requestNumber: row.requestNumber,
            requester: row.requesterName,
            amount: row.estimatedValue,
            date: row.approvedDate || row.requestedDate,
          })),
          rejectedRequests: rejected.map((row) => ({
            requestNumber: row.requestNumber,
            requester: row.requesterName,
            amount: row.estimatedValue,
            date: row.rejectedDate || row.requestedDate,
            reason: row.rejectionReason || 'No reason provided',
          })),
        },
      };
    });

    this.reports.set(reports);
  }

  private periodKey(date: Date): string {
    if (this.periodMode === 'day') {
      return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    }
    if (this.periodMode === 'week') {
      const monday = new Date(date);
      monday.setHours(0, 0, 0, 0);
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      const monthDay = (v: Date) => v.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      return `${monthDay(monday)} – ${monthDay(sunday)}${monday.getFullYear() !== sunday.getFullYear() ? ` ${sunday.getFullYear()}` : ''}`;
    }
    return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  }

  viewReport(report: ApprovalReport): void {
    this.selectedReport.set(report);
    this.showDetailsModal.set(true);
  }

  closeDetailsModal(): void {
    this.showDetailsModal.set(false);
    this.selectedReport.set(null);
  }

  async downloadReport(report: ApprovalReport): Promise<void> {
    await downloadReportPdf('Approval Report', report.reportName, this.buildDetails(report));
  }

  protected totalDecisions(report: ApprovalReport): number {
    return report.totalApprovals + report.totalRejections;
  }

  protected approvalRate(report: ApprovalReport): number {
    const total = this.totalDecisions(report);
    return total > 0 ? Math.round((report.totalApprovals / total) * 100) : 0;
  }

  protected totalApprovedValue(report: ApprovalReport): number {
    return report.details?.approvedRequests.reduce((sum, req) => sum + req.amount, 0) ?? 0;
  }

  protected totalRejectedValue(report: ApprovalReport): number {
    return report.details?.rejectedRequests.reduce((sum, req) => sum + req.amount, 0) ?? 0;
  }

  private buildDetails(report: ApprovalReport): ReportDetailRow[] {
    return [
      { label: 'Report Name', value: report.reportName },
      { label: 'Generated By', value: report.generatedBy },
      { label: 'Generated Date', value: report.generatedDate },
      { label: 'Total Decisions', value: this.totalDecisions(report) },
      { label: 'Total Approvals', value: report.totalApprovals },
      { label: 'Total Rejections', value: report.totalRejections },
      { label: 'Approval Rate', value: `${this.approvalRate(report)}%` },
      { label: 'Average Response Time', value: report.avgResponseTime },
      { label: 'Approved Value', value: `$${this.totalApprovedValue(report).toLocaleString()}` },
      { label: 'Rejected Value', value: `$${this.totalRejectedValue(report).toLocaleString()}` },
      {
        label: 'Approved Requests',
        value:
          report.details?.approvedRequests
            .map((req) => `${req.requestNumber} | ${req.requester} | $${req.amount.toLocaleString()} | ${req.date}`)
            .join('\n') || 'No approved requests',
      },
      {
        label: 'Rejected Requests',
        value:
          report.details?.rejectedRequests
            .map(
              (req) =>
                `${req.requestNumber} | ${req.requester} | $${req.amount.toLocaleString()} | ${req.date} | ${req.reason}`,
            )
            .join('\n') || 'No rejected requests',
      },
    ];
  }
}
