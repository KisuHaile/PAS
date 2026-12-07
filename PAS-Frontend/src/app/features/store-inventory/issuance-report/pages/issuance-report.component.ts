import { Component, signal, computed, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IssuanceReportService, IssuanceReportItem } from '../services/issuance-report.service';

interface Issuance {
  date: string;
  sivNumber: string;
  requester: string;
  department: string;
  item: string;
  quantity: number;
  value: number;
}

@Component({
  selector: 'app-issuance-report',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './issuance-report.component.html',
  styleUrls: ['./issuance-report.component.scss']
})
export class IssuanceReportComponent implements OnInit {
  private readonly reportService = inject(IssuanceReportService);

  dateRange = {
    start: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0]
  };
  warehouseFilter = signal('All Warehouses');
  departmentFilter = signal('All Departments');
  categoryFilter = signal('All Categories');
  requesterFilter = signal('All Requesters');
  format = signal('PDF');

  warehouses: string[] = ['All Warehouses'];
  categories: string[] = ['All Categories'];
  formats = ['PDF', 'Excel', 'CSV'];

  get departments(): string[] {
    const unique = Array.from(new Set(this.issuances().map((i) => i.department).filter(Boolean)));
    return ['All Departments', ...unique];
  }

  get requesters(): string[] {
    const unique = Array.from(new Set(this.issuances().map((i) => i.requester).filter(Boolean)));
    return ['All Requesters', ...unique];
  }

  issuances = signal<Issuance[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);

  // Computed summary statistics
  totalSIVs = computed(() => this.issuances().length);
  totalItemsIssued = computed(() =>
    this.issuances().reduce((sum, item) => sum + (Number(item.quantity) || 0), 0)
  );
  totalValueIssued = computed(() =>
    this.issuances().reduce((sum, item) => sum + (Number(item.value) || 0), 0)
  );
  avgPerDay = computed(() => {
    const list = this.issuances();
    if (!list.length) return '0 units/day';
    const totalUnits = list.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
    return `${Math.round(totalUnits / 30)} units/day`;
  });
  activeUsers = computed(() => {
    const unique = new Set(this.issuances().map(i => i.requester).filter(r => !!r));
    return unique.size;
  });

  // Issuance by department
  issuanceByDepartment = computed(() => {
    const list = this.issuances();
    if (!list.length) return [];

    const deptMap = new Map<string, { units: number; value: number }>();
    for (const item of list) {
      const dept = item.department || 'General';
      const existing = deptMap.get(dept) || { units: 0, value: 0 };
      existing.units += Number(item.quantity) || 0;
      existing.value += Number(item.value) || 0;
      deptMap.set(dept, existing);
    }

    const totalUnits = list.reduce((s, i) => s + (Number(i.quantity) || 0), 0);

    return Array.from(deptMap.entries()).map(([name, data]) => ({
      name,
      units: data.units,
      value: data.value,
      percentage: totalUnits > 0 ? Math.round((data.units / totalUnits) * 100) : 0
    })).sort((a, b) => b.units - a.units);
  });

  // Top requested items
  topRequestedItems = computed(() => {
    const list = this.issuances();
    if (!list.length) return [];

    const itemMap = new Map<string, { requests: number; value: number }>();
    for (const it of list) {
      const name = it.item || 'Catalog Item';
      const existing = itemMap.get(name) || { requests: 0, value: 0 };
      existing.requests += 1;
      existing.value += Number(it.value) || 0;
      itemMap.set(name, existing);
    }

    const maxReqs = Math.max(...Array.from(itemMap.values()).map(i => i.requests), 1);

    return Array.from(itemMap.entries()).map(([name, data]) => ({
      name,
      requests: data.requests,
      value: data.value,
      percentage: Math.round((data.requests / maxReqs) * 100)
    })).sort((a, b) => b.requests - a.requests).slice(0, 5);
  });

  // Top requesters
  topRequesters = computed(() => {
    const list = this.issuances();
    if (!list.length) return [];

    const reqMap = new Map<string, { requests: number; value: number }>();
    for (const it of list) {
      const name = it.requester || 'Employee';
      const existing = reqMap.get(name) || { requests: 0, value: 0 };
      existing.requests += 1;
      existing.value += Number(it.value) || 0;
      reqMap.set(name, existing);
    }

    const maxReqs = Math.max(...Array.from(reqMap.values()).map(r => r.requests), 1);

    return Array.from(reqMap.entries()).map(([name, data]) => ({
      name,
      requests: data.requests,
      value: data.value,
      percentage: Math.round((data.requests / maxReqs) * 100)
    })).sort((a, b) => b.requests - a.requests).slice(0, 5);
  });

  barHeights = computed(() => {
    const list = this.issuances();
    if (!list.length) return [];

    const buckets = Array(8).fill(0);
    const now = Date.now();
    const oneWeek = 7 * 24 * 60 * 60 * 1000;

    for (const item of list) {
      const ts = new Date(item.date).getTime();
      if (!isNaN(ts)) {
        const diffWeeks = Math.floor((now - ts) / oneWeek);
        if (diffWeeks >= 0 && diffWeeks < 8) {
          buckets[7 - diffWeeks] += Number(item.quantity) || 0;
        }
      }
    }

    const maxVal = Math.max(...buckets, 1);
    return buckets.map((v) => (v > 0 ? Math.max(16, Math.round((v / maxVal) * 160)) : 8));
  });

  filteredIssuances = signal<Issuance[]>([]);

  ngOnInit(): void {
    this.loadIssuanceReport();
  }

  loadIssuanceReport(): void {
    this.loading.set(true);
    this.error.set(null);

    this.reportService.getIssuanceReport({
      dateFrom: this.dateRange.start,
      dateTo: this.dateRange.end,
      pageSize: 100
    }).subscribe({
      next: (res) => {
        if (res.success !== false && Array.isArray(res.data)) {
          this.issuances.set(res.data);
        } else {
          this.error.set(res.message || 'Failed to load issuance report');
        }
        this.loading.set(false);
        this.filterIssuances();
      },
      error: (err) => {
        console.error('Error loading issuance report:', err);
        this.error.set('Failed to load issuance report. Please try again.');
        this.loading.set(false);
      }
    });
  }

  filterIssuances(): void {
    const department = this.departmentFilter();
    const requester = this.requesterFilter();
    const category = this.categoryFilter();

    this.filteredIssuances.set(
      this.issuances().filter(issuance => {
        const matchesDepartment = department === 'All Departments' || issuance.department === department;
        const matchesRequester = requester === 'All Requesters' || issuance.requester === requester;
        return matchesDepartment && matchesRequester;
      })
    );
  }

  onDepartmentChange(value: string): void {
    this.departmentFilter.set(value);
    this.filterIssuances();
  }

  onRequesterChange(value: string): void {
    this.requesterFilter.set(value);
    this.filterIssuances();
  }

  isLoading = signal(false);
  reportGenerated = signal(false);
  lastRunTime = signal<Date | null>(null);

  generateReport(): void {
    this.isLoading.set(true);
    this.reportGenerated.set(false);

    setTimeout(() => {
      this.filterIssuances();
      this.reportGenerated.set(true);
      this.lastRunTime.set(new Date());
      this.isLoading.set(false);
    }, 1500);
  }

  exportToExcel(): void {
    const issuances = this.filteredIssuances();
    const headers = ['Date', 'SIV Number', 'Requester', 'Department', 'Item', 'Quantity', 'Value'];
    const csvContent = [
      headers.join(','),
      ...issuances.map(i => [
        i.date,
        i.sivNumber,
        i.requester,
        i.department,
        i.item,
        i.quantity,
        i.value
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', 'issuance_report.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  exportToPDF(): void {
    window.print();
  }

  emailReport(): void {
    const subject = encodeURIComponent('Issuance Report');
    const body = encodeURIComponent(`Issuance Report Summary:\n\nTotal SIVs: ${this.totalSIVs()}\nTotal Items: ${this.totalItemsIssued()}\nTotal Value: $${this.totalValueIssued().toLocaleString()}\nAvg Per Day: ${this.avgPerDay()}\nActive Users: ${this.activeUsers()}`);
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  }

  printReport(): void {
    window.print();
  }

  showScheduleModal = signal(false);
  scheduleFrequency = signal('weekly');
  scheduleEmail = signal('');
  scheduleDate = signal('');

  scheduleReport(): void {
    this.showScheduleModal.set(true);
  }

  closeScheduleModal(): void {
    this.showScheduleModal.set(false);
  }

  saveSchedule(): void {
    alert('Report scheduled successfully!');
    this.closeScheduleModal();
  }

  formatValue(value: number): string {
    if (value >= 1000) {
      return '$' + (value / 1000).toFixed(0) + 'K';
    }
    return '$' + value.toString();
  }

}

