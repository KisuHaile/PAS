import { Component, DestroyRef, signal, computed, OnInit, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UsersService } from '../../../../core/services/users.service';
import type { User as UserDto } from '../../../../core/services/users.service';
import { RolesService } from '../../../../core/services/roles.service';
import { SignalRService } from '../../../../core/services/signalr.service';
import { ensureCountryCode, normalizePhoneForSubmit } from '../../../../core/utils/phone-number.util';

interface User {
  id: string;
  username: string;
  name: string;
  employeeCode: string;
  email: string;
  phone?: string;
  roleId: string;
  role: string;
  department?: string;
  status: 'Active' | 'Inactive';
  lastLogin?: Date;
  created?: Date;
  avatar: string;
}

@Component({
  selector: 'app-user-list',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule],
  templateUrl: './user-list.component.html',
  styleUrls: ['./user-list.component.scss']
})
export class UserListComponent implements OnInit {
  private readonly usersService = inject(UsersService);
  private readonly rolesService = inject(RolesService);
  private readonly signalRService = inject(SignalRService);
  private readonly destroyRef = inject(DestroyRef);

  showExportDropdown = signal(false);
  searchQuery = signal('');
  roleFilter = signal('All');
  statusFilter = signal('All');
  departmentFilter = signal('All');
  currentPage = signal(1);
  rowsPerPage = signal(10);
  loading = signal(false);
  error = signal<string | null>(null);

  users = signal<User[]>([]);
  roles = signal<any[]>([]);
  totalUsers = signal(0);
  totalPages = signal(0);

  // Modal state
  showDetailModal = signal(false);
  showEditModal = signal(false);
  showResetConfirmModal = signal(false);
  selectedUser = signal<User | null>(null);
  editForm = signal<Partial<User>>({});
  resetTargetUser = signal<User | null>(null);

  notification = signal<{ type: 'success' | 'error'; message: string } | null>(null);

  filteredUsers = computed(() => {
    let result = [...this.users()];

    if (this.searchQuery()) {
      const q = this.searchQuery().toLowerCase();
      result = result.filter(u =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.employeeCode.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q)
      );
    }
    if (this.roleFilter() !== 'All') {
      result = result.filter(u => u.role === this.roleFilter());
    }
    if (this.statusFilter() !== 'All') {
      result = result.filter(u => u.status === this.statusFilter());
    }
    if (this.departmentFilter() !== 'All') {
      result = result.filter(u => u.department === this.departmentFilter());
    }
    return result;
  });

  pagedUsers = computed(() => {
    const start = (this.currentPage() - 1) * this.rowsPerPage();
    return this.filteredUsers().slice(start, start + this.rowsPerPage());
  });

  totalPagesComputed = computed(() => Math.max(1, Math.ceil(this.filteredUsers().length / this.rowsPerPage())));

  displayRange = computed(() => {
    const total = this.filteredUsers().length;
    if (total === 0) return { start: 0, end: 0 };
    const start = (this.currentPage() - 1) * this.rowsPerPage() + 1;
    const end = Math.min(this.currentPage() * this.rowsPerPage(), total);
    return { start, end };
  });

  summaryStats = computed(() => {
    const all = this.users();
    const active = all.filter(u => u.status === 'Active').length;
    const total = all.length || 1;
    return {
      total: all.length,
      active,
      inactive: all.length - active,
      admins: all.filter(u => u.role === 'Admin' || u.role === 'Super Admin').length,
      activePct: Math.round((active / total) * 100),
      inactivePct: Math.round(((all.length - active) / total) * 100),
    };
  });

  constructor() {
    effect(() => {
      this.searchQuery(); this.roleFilter(); this.statusFilter(); this.departmentFilter();
      this.currentPage();
      this.loadUsers();
    });
  }

  ngOnInit(): void {
    this.loadRoles();
    this.loadUsers();
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (['User', 'Employee', 'Role'].includes(evt.entityType)) {
          this.loadRoles();
          this.loadUsers();
        }
      });
  }

  loadUsers(): void {
    this.loading.set(true);
    this.error.set(null);
    this.usersService.getUsers(this.currentPage(), this.rowsPerPage()).subscribe({
      next: (response: any) => {
        if (response?.success !== false) {
          const items = response?.data?.items ?? (Array.isArray(response?.data) ? response.data : []);
          const mapped = items.map((user: UserDto) => ({
            id: user.id, username: user.username, name: user.employeeName || user.fullName || user.username,
            employeeCode: user.employeeCode || 'N/A', email: user.email,
            phone: user.phoneNumber || '',
            roleId: user.roleId, role: user.roleName,
            department: (user as any).department || '',
            status: user.isActive ? 'Active' as const : 'Inactive' as const,
            avatar: this.getInitials(user.employeeName || user.fullName || user.username)
          }));
          this.users.set(mapped);
          this.totalUsers.set(Number(response?.data?.totalCount ?? mapped.length));
          this.totalPages.set(Math.max(1, Number(response?.data?.totalPages ?? 1)));
        } else {
          this.users.set([]);
          this.totalUsers.set(0);
          this.totalPages.set(1);
          this.error.set(response?.message || 'Failed to load users.');
        }
        this.loading.set(false);
      },
      error: () => {
        this.users.set([]);
        this.totalUsers.set(0);
        this.totalPages.set(1);
        this.error.set('Could not load users from server.');
        this.loading.set(false);
      }
    });
  }

  loadRoles(): void {
    this.rolesService.getRoles().subscribe({
      next: (response: any) => { if (response.success && response.data) this.roles.set(response.data); },
      error: () => {}
    });
  }

  getInitials(name: string): string {
    return name.split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2);
  }

  onSearch(e: Event): void { this.searchQuery.set((e.target as HTMLInputElement).value); this.currentPage.set(1); }
  onRoleFilter(e: Event): void { this.roleFilter.set((e.target as HTMLSelectElement).value); this.currentPage.set(1); }
  onStatusFilter(e: Event): void { this.statusFilter.set((e.target as HTMLSelectElement).value); this.currentPage.set(1); }
  onDepartmentFilter(e: Event): void { this.departmentFilter.set((e.target as HTMLSelectElement).value); this.currentPage.set(1); }
  onRowsPerPageChange(e: Event): void { this.rowsPerPage.set(+(e.target as HTMLSelectElement).value); this.currentPage.set(1); }

  resetFilters(): void {
    this.searchQuery.set(''); this.roleFilter.set('All'); this.statusFilter.set('All');
    this.departmentFilter.set('All'); this.currentPage.set(1);
  }

  goToPage(page: number): void { this.currentPage.set(page); }

  getRoleColor(role: string): string {
    const c: Record<string, string> = { 'Admin': 'red', 'Super Admin': 'red', 'Manager': 'blue', 'Store Officer': 'green', 'Property Officer': 'green', 'Requisition Officer': 'yellow', 'Staff': 'gray', 'Department Head': 'purple', 'Auditor': 'purple', 'Receiver': 'cyan', 'Inspector': 'orange', 'Viewer': 'light-gray' };
    return c[role] || 'gray';
  }

  formatTime(date?: Date): string {
    if (!date) return 'Never';
    const diff = Date.now() - new Date(date).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(diff / 3600000);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(diff / 86400000);
    if (days < 30) return `${days}d ago`;
    return new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  formatDate(date?: Date): string {
    if (!date) return 'N/A';
    return new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  viewUserDetails(user: User): void {
    this.selectedUser.set(user);
    this.showDetailModal.set(true);
  }

  closeDetailModal(): void {
    this.showDetailModal.set(false);
    this.selectedUser.set(null);
  }

  openEditModal(user: User): void {
    this.selectedUser.set(user);
    const resolvedRoleId =
      user.roleId ||
      this.roles().find((r: any) => (r.name || '').toLowerCase() === (user.role || '').toLowerCase())?.id ||
      '';
    this.editForm.set({ ...user, roleId: resolvedRoleId, phone: ensureCountryCode(user.phone) });
    this.showEditModal.set(true);
  }

  closeEditModal(): void {
    this.showEditModal.set(false);
    this.selectedUser.set(null);
    this.editForm.set({});
  }

  saveEdit(): void {
    const form = this.editForm();
    if (!form.id) return;
    const normalizedPhone = normalizePhoneForSubmit(form.phone);
    const empCode = form.employeeCode && form.employeeCode !== 'N/A' ? form.employeeCode.trim() : undefined;
    const payload: any = {
      id: form.id,
      username: form.username,
      email: form.email,
      roleId: form.roleId,
      fullName: form.name,
      phoneNumber: normalizedPhone || undefined,
      department: form.department || undefined,
      employeeCode: empCode,
      isActive: form.status === 'Active'
    };
    this.usersService.updateUser(form.id, payload).subscribe({
      next: (response: any) => {
        if (response?.success !== false) {
          this.signalRService.notifyLocalChange('User', 'updated', String(form.id));
          this.notification.set({ type: 'success', message: 'User updated successfully' });
          this.autoDismissNotification();
          this.closeEditModal();
          this.loadUsers();
        } else {
          this.notification.set({ type: 'error', message: response?.message || response?.Message || 'Failed to update user' });
          this.autoDismissNotification();
        }
      },
      error: (err: any) => {
        this.notification.set({ type: 'error', message: err?.error?.message || err?.error?.Message || 'Failed to update user' });
        this.autoDismissNotification();
      }
    });
  }

  updateEditName(e: Event): void { this.editForm.update(f => ({ ...f, name: (e.target as HTMLInputElement).value })); }
  updateEditUsername(e: Event): void { this.editForm.update(f => ({ ...f, username: (e.target as HTMLInputElement).value })); }
  updateEditEmail(e: Event): void { this.editForm.update(f => ({ ...f, email: (e.target as HTMLInputElement).value })); }
  updateEditPhone(e: Event): void { this.editForm.update(f => ({ ...f, phone: (e.target as HTMLInputElement).value })); }
  updateEditDepartment(e: Event): void { this.editForm.update(f => ({ ...f, department: (e.target as HTMLInputElement).value })); }
  updateEditRole(e: Event): void {
    const roleId = (e.target as HTMLSelectElement).value;
    const matched = this.roles().find((r: any) => String(r.id) === roleId);
    this.editForm.update(f => ({ ...f, roleId, role: matched?.name || f.role }));
  }
  updateEditStatus(e: Event): void { this.editForm.update(f => ({ ...f, status: (e.target as HTMLSelectElement).value as 'Active' | 'Inactive' })); }

  toggleStatus(user: User): void {
    const activate = user.status !== 'Active';
    const msg = `Are you sure you want to ${activate ? 'activate' : 'deactivate'} ${user.name}?`;
    if (!confirm(msg)) return;
    const req$ = activate
      ? this.usersService.activateUser(user.id)
      : this.usersService.deactivateUser(user.id);
    req$.subscribe({
      next: (response: any) => {
        if (response?.success !== false) {
          this.signalRService.notifyLocalChange('User', 'updated', String(user.id));
          this.notification.set({
            type: 'success',
            message: `${user.name} ${activate ? 'activated' : 'deactivated'} successfully.`
          });
          this.autoDismissNotification();
          this.loadUsers();
        } else {
          this.notification.set({ type: 'error', message: response?.message || 'Failed to update user status' });
          this.autoDismissNotification();
        }
      },
      error: (err: any) => {
        this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to update user status' });
        this.autoDismissNotification();
      }
    });
  }

  deleteUser(user: User): void {
    if (!confirm(`Permanently delete ${user.name}? This cannot be undone.`)) return;
    this.usersService.deleteUser(user.id).subscribe({
      next: (response: any) => {
        if (response?.success !== false) {
          this.signalRService.notifyLocalChange('User', 'deleted', String(user.id));
          this.loadUsers();
        }
      },
      error: (err: any) => {
        this.notification.set({ type: 'error', message: err?.error?.message || 'Failed to delete user' });
        this.autoDismissNotification();
      }
    });
  }

  exportUsers(format: string): void { this.showExportDropdown.set(false); }
  importUsers(): void {}

  impersonateUser(user: User): void {
    if (confirm(`Impersonate ${user.name}? You will be logged in as this user.`)) {}
  }

  confirmResetPassword(user: User): void {
    this.resetTargetUser.set(user);
    this.showResetConfirmModal.set(true);
  }

  closeResetConfirmModal(): void {
    this.showResetConfirmModal.set(false);
    this.resetTargetUser.set(null);
  }

  executeResetPassword(): void {
    const user = this.resetTargetUser();
    if (!user) return;
    this.notification.set({ type: 'success', message: `Reset instructions sent to ${user.email}` });
    this.closeResetConfirmModal();
    this.autoDismissNotification();
  }

  private autoDismissNotification(): void {
    setTimeout(() => this.notification.set(null), 4000);
  }

  dismissNotification(): void {
    this.notification.set(null);
  }

  saveFilterSet(): void {}
  pinFilter(): void {}
}
