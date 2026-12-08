import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  downloadReportPdf,
  ReportDetailRow,
} from '../compliance-reports/report-actions.util';
import { ManagerDataService } from '../../../../core/services/manager-data.service';
import { CurrentUserService } from '../../../../core/services/current-user.service';

interface RequestReport {
  id: string;
  reportName: string;
  generatedBy: string;
  generatedDate: string;
  totalRequests: number;
  pendingRequests: number;
  approvedRequests: number;
  totalValue: number;
  details?: {
    requests: Array<{ 
      requestNumber: string; 
      requester: string; 
      department: string;
      status: string;
      amount: number; 
      date: string;
    }>;
  };
}

@Component({
  selector: 'app-request-reports',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './request-reports.component.html',
  styleUrls: ['./request-reports.component.scss']
})
export class RequestReportsComponent implements OnInit {
  private readonly managerData = inject(ManagerDataService);
  private readonly currentUserService = inject(CurrentUserService);

  protected readonly reports = signal<RequestReport[]>([]);
  protected readonly departments = signal<string[]>([]);
  protected periodMode: 'day' | 'week' | 'month' = 'month';
  protected selectedDepartment = 'All';

  private loadedRequests: Array<{
    requestNumber: string;
    requester: string;
    department: string;
    status: string;
    amount: number;
    date: string;
  }> = [];

  protected selectedReport = signal<RequestReport | null>(null);
  protected showDetailsModal = signal(false);

  ngOnInit(): void {
    this.managerData.syncServiceRequests().subscribe(() => {
      const requests = this.managerData.requestRows();
      this.loadedRequests = requests.map((row) => ({
        requestNumber: row.requestNumber,
        requester: row.requesterName,
        department: row.department,
        status: row.status,
        amount: row.estimatedValue,
        date: row.requestedDate,
      }));
      this.departments.set(Array.from(new Set(this.loadedRequests.map((row) => row.department).filter(Boolean))).sort());
      this.buildReports();
    });
  }

  protected setPeriodMode(mode: 'day' | 'week' | 'month'): void {
    this.periodMode = mode;
    this.buildReports();
  }

  protected setDepartment(department: string): void {
    this.selectedDepartment = department;
    this.buildReports();
  }

  viewReport(report: RequestReport): void {
    this.selectedReport.set(report);
    this.showDetailsModal.set(true);
  }

  closeDetailsModal(): void {
    this.showDetailsModal.set(false);
    this.selectedReport.set(null);
  }

  async downloadReport(report: RequestReport): Promise<void> {
    await downloadReportPdf('Department Request Report', report.reportName, this.buildDetails(report));
  }

  protected completedRequests(report: RequestReport): number {
    return Math.max(0, report.totalRequests - report.pendingRequests - report.approvedRequests);
  }

  protected approvalRate(report: RequestReport): number {
    return report.totalRequests > 0 ? Math.round((report.approvedRequests / report.totalRequests) * 100) : 0;
  }

  protected averageRequestValue(report: RequestReport): number {
    return report.totalRequests > 0 ? Math.round(report.totalValue / report.totalRequests) : 0;
  }

  protected departmentsCovered(report: RequestReport): string {
    const departments = new Set(report.details?.requests.map((request) => request.department).filter(Boolean));
    return Array.from(departments).join(', ') || 'No departments';
  }

  private buildReports(): void {
    const user = this.currentUserService.getCurrentUserValue();
    const generatedBy = user?.fullName || user?.username || 'Eleni Grefie (Manager)';
    const generatedDate = new Date().toLocaleDateString();
    const filtered = this.loadedRequests.filter((row) =>
      this.selectedDepartment === 'All' || row.department === this.selectedDepartment,
    );

    const groups = new Map<string, typeof filtered>();
    for (const row of filtered) {
      const date = new Date(row.date);
      if (Number.isNaN(date.getTime())) continue;
      const period =
        this.periodMode === 'day'
          ? this.dayKey(date)
          : this.periodMode === 'week'
            ? this.weekKey(date)
            : this.monthKey(date);
      const periodRows = groups.get(period) ?? [];
      periodRows.push(row);
      groups.set(period, periodRows);
    }

    const reports = Array.from(groups.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([period, rows]) => ({
        id: `${this.periodMode}-${period}`,
        reportName: `Department Request Report - ${period}`,
        generatedBy,
        generatedDate,
        totalRequests: rows.length,
        pendingRequests: rows.filter((row) => row.status === 'Pending').length,
        approvedRequests: rows.filter((row) => row.status === 'Approved').length,
        totalValue: rows.reduce((sum, row) => sum + row.amount, 0),
        details: { requests: rows },
      }));

    this.reports.set(reports);
  }

  private dayKey(date: Date): string {
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  private weekKey(date: Date): string {
    const monday = new Date(date);
    monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const monthDay = (value: Date) => value.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return `${monthDay(monday)} – ${monthDay(sunday)}${monday.getFullYear() !== sunday.getFullYear() ? ` ${sunday.getFullYear()}` : ''}`;
  }

  private monthKey(date: Date): string {
    return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  }

  private buildDetails(report: RequestReport): ReportDetailRow[] {
    return [
      { label: 'Report Name', value: report.reportName },
      { label: 'Generated By', value: report.generatedBy },
      { label: 'Generated Date', value: report.generatedDate },
      { label: 'Departments Covered', value: this.departmentsCovered(report) },
      { label: 'Total Requests', value: report.totalRequests },
      { label: 'Pending Requests', value: report.pendingRequests },
      { label: 'Approved Requests', value: report.approvedRequests },
      { label: 'Other/Completed Requests', value: this.completedRequests(report) },
      { label: 'Approval Rate', value: `${this.approvalRate(report)}%` },
      { label: 'Total Value', value: `$${report.totalValue.toLocaleString()}` },
      { label: 'Average Request Value', value: `$${this.averageRequestValue(report).toLocaleString()}` },
      {
        label: 'Request Details',
        value:
          report.details?.requests
            .map(
              (req) =>
                `${req.requestNumber} | ${req.requester} | ${req.department} | ${req.status} | $${req.amount.toLocaleString()} | ${req.date}`,
            )
            .join('\n') || 'No requests',
      },
    ];
  }
}
