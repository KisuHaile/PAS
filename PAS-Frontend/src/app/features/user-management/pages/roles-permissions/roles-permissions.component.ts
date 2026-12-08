import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RolesService } from '../../../../core/services/roles.service';
import { SignalRService } from '../../../../core/services/signalr.service';
import {
  PermissionCategoryGroup,
  PERMISSIONS,
  buildCorePermissionMatrix,
  getRolePermissionPreset,
} from '../../../../core/constants/permissions.const';

interface RoleRow {
  id: string;
  name: string;
  userCount: number;
  color: string;
  description: string;
  permissions: string[];
}

@Component({
  selector: 'app-roles-permissions',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './roles-permissions.component.html',
  styleUrls: ['./roles-permissions.component.scss'],
})
export class RolesPermissionsComponent implements OnInit {
  private readonly rolesService = inject(RolesService);
  private readonly signalRService = inject(SignalRService);
  private readonly destroyRef = inject(DestroyRef);

  selectedRole = signal<string | null>(null);
  showCreateModal = signal(false);
  searchQuery = signal('');
  saving = signal(false);

  roles = signal<RoleRow[]>([]);

  permissions: PermissionCategoryGroup[] = [
    ...buildCorePermissionMatrix(),
    {
      category: 'Notification Settings',
      icon: 'bi bi-bell',
      items: [
        { name: 'Welcome Email with Login Credentials', code: PERMISSIONS.NOTIFY_WELCOME_EMAIL, checked: false },
        { name: 'Email Notifications for Approvals', code: PERMISSIONS.NOTIFY_APPROVAL_EMAILS, checked: false },
        { name: 'Low Stock Alerts', code: PERMISSIONS.NOTIFY_LOW_STOCK_ALERTS, checked: false },
        { name: 'System Announcements', code: PERMISSIONS.NOTIFY_SYSTEM_ANNOUNCEMENTS, checked: false },
      ],
    },
    {
      category: 'Receiving & Inspections',
      icon: 'bi bi-box-seam',
      items: [
        { name: 'View GRN', code: 'Receiving.View', checked: false },
        { name: 'Create GRN', code: 'Receiving.Create', checked: false },
        { name: 'Inspect Items', code: 'Receiving.Inspection.Perform', checked: false },
        { name: 'View Inspections', code: 'Receiving.Inspection.View', checked: false },
      ],
    },
    {
      category: 'Workflows & Reports',
      icon: 'bi bi-bar-chart',
      items: [
        { name: 'View Workflows', code: 'Workflow.View', checked: false },
        { name: 'Create Workflows', code: 'Workflow.Create', checked: false },
        { name: 'Edit Workflows', code: 'Workflow.Edit', checked: false },
        { name: 'Delete Workflows', code: 'Workflow.Delete', checked: false },
        { name: 'Manage Approvers', code: 'Workflow.Approvers.Manage', checked: false },
        { name: 'View Reports', code: 'Reports.View', checked: false },
        { name: 'Export Reports', code: 'Reports.Export', checked: false },
        { name: 'View Audit Logs', code: 'Audit.View', checked: false },
      ],
    },
    {
      category: 'Locations & Safety Boxes',
      icon: 'bi bi-geo-alt',
      items: [
        { name: 'View Locations', code: 'Property.Locations.View', checked: false },
        { name: 'Manage Locations', code: 'Property.Locations.Manage', checked: false },
        { name: 'View Safety Boxes', code: 'Property.SafetyBoxes.View', checked: false },
        { name: 'Manage Safety Boxes', code: 'Property.SafetyBoxes.Manage', checked: false },
      ],
    },
  ];

  ngOnInit(): void {
    this.loadRoles();
    this.signalRService.entityChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (['Role', 'User'].includes(evt.entityType)) {
          this.loadRoles();
        }
      });
  }

  private loadRoles(): void {
    this.rolesService.getRoles().subscribe({
      next: (res: any) => {
        const list = Array.isArray(res?.data) ? res.data : [];
        const palette = ['red', 'blue', 'green', 'gray', 'purple', 'orange'];
        this.roles.set(
          list.map((r: any, i: number) => ({
            id: String(r.id),
            name: r.roleName || r.name || 'Role',
            userCount: r.userCount ?? 0,
            color: palette[i % palette.length],
            description: r.description || '',
            permissions: Array.isArray(r.permissions) && r.permissions.length > 0
              ? r.permissions
              : getRolePermissionPreset(r.roleName || r.name),
          })),
        );
        const current = this.selectedRole();
        const targetId = current && list.some((r: any) => String(r.id) === current)
          ? current
          : (list[0] ? String(list[0].id) : null);
        if (targetId) {
          this.selectRole(targetId);
        }
      },
      error: (err: any) => {
        console.error('Failed to load roles', err);
        this.roles.set([]);
      },
    });
  }

  selectRole(roleId: string): void {
    this.selectedRole.set(roleId);
    const role = this.roles().find((r) => r.id === roleId);
    const activeSet = new Set(role?.permissions ?? getRolePermissionPreset(role?.name));
    for (const group of this.permissions) {
      for (const item of group.items) {
        item.checked = activeSet.has(item.code);
      }
    }
  }

  filteredPermissions(): PermissionCategoryGroup[] {
    const q = this.searchQuery().trim().toLowerCase();
    if (!q) return this.permissions;
    return this.permissions
      .map((group) => ({
        ...group,
        items: group.items.filter(
          (it) =>
            it.name.toLowerCase().includes(q) ||
            it.code.toLowerCase().includes(q) ||
            group.category.toLowerCase().includes(q),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }

  getSelectedRole(): RoleRow | undefined {
    return this.roles().find((r) => r.id === this.selectedRole());
  }

  openCreateModal(): void {
    this.showCreateModal.set(true);
  }

  closeCreateModal(): void {
    this.showCreateModal.set(false);
  }

  saveChanges(): void {
    const role = this.getSelectedRole();
    if (!role) return;
    const selectedCodes = this.permissions
      .flatMap((g) => g.items)
      .filter((i) => i.checked)
      .map((i) => i.code);
    this.saving.set(true);
    this.rolesService.updateRolePermissions(role.id, selectedCodes).subscribe({
      next: () => {
        this.saving.set(false);
        this.roles.update((rows) =>
          rows.map((r) => (r.id === role.id ? { ...r, permissions: selectedCodes } : r)),
        );
        alert(`Permissions saved for ${role.name}.`);
      },
      error: (err: any) => {
        this.saving.set(false);
        alert(err?.error?.message || 'Failed to save permissions.');
      },
    });
  }

  resetPermissions(): void {
    const role = this.getSelectedRole();
    if (!role) return;
    if (!confirm(`Reset ${role.name} permissions to recommended defaults?`)) return;
    this.saving.set(true);
    this.rolesService.resetRolePermissions(role.id).subscribe({
      next: (res: any) => {
        this.saving.set(false);
        const defaults: string[] = Array.isArray(res?.data) && res.data.length
          ? res.data
          : getRolePermissionPreset(role.name);
        this.roles.update((rows) =>
          rows.map((r) => (r.id === role.id ? { ...r, permissions: defaults } : r)),
        );
        this.selectRole(role.id);
        alert(`Permissions reset to defaults for ${role.name}.`);
      },
      error: () => {
        this.saving.set(false);
        const defaults = getRolePermissionPreset(role.name);
        this.roles.update((rows) =>
          rows.map((r) => (r.id === role.id ? { ...r, permissions: defaults } : r)),
        );
        this.selectRole(role.id);
      },
    });
  }
}
