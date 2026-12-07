import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RolesService } from '../../../../core/services/roles.service';
import { SignalRService } from '../../../../core/services/signalr.service';

interface RoleRow {
  id: string;
  name: string;
  userCount: number;
  color: string;
  description: string;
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

  roles = signal<RoleRow[]>([]);

  permissions = [
    {
      category: 'Dashboard',
      icon: 'bi bi-grid',
      items: [
        { name: 'View Dashboard', checked: true },
        { name: 'Export Dashboard', checked: false },
        { name: 'Widget Management', checked: false },
      ],
    },
    {
      category: 'Property Management',
      icon: 'bi bi-building',
      items: [
        { name: 'View Properties', checked: true },
        { name: 'Create Properties', checked: true },
        { name: 'Edit Properties', checked: true },
        { name: 'Delete Properties', checked: false },
        { name: 'Transfer Properties', checked: false },
        { name: 'Assign Location', checked: false },
      ],
    },
    {
      category: 'Inventory Management',
      icon: 'bi bi-boxes',
      items: [
        { name: 'View Stock', checked: true },
        { name: 'Adjust Stock', checked: true },
        { name: 'Transfer Stock', checked: false },
        { name: 'Export Inventory', checked: true },
        { name: 'Set Alerts', checked: false },
      ],
    },
    {
      category: 'Requisitions',
      icon: 'bi bi-file-text',
      items: [
        { name: 'View Requisitions', checked: true },
        { name: 'Create Requisitions', checked: true },
        { name: 'Edit Requisitions', checked: true },
        { name: 'Delete Requisitions', checked: false },
        { name: 'Approve Requisitions', checked: true },
        { name: 'Reject Requisitions', checked: true },
        { name: 'Issue Items', checked: true },
      ],
    },
    {
      category: 'Receiving',
      icon: 'bi bi-box-seam',
      items: [
        { name: 'View GRN', checked: true },
        { name: 'Create GRN', checked: true },
        { name: 'Inspect Items', checked: false },
        { name: 'Return to Supplier', checked: false },
      ],
    },
    {
      category: 'User Management',
      icon: 'bi bi-people',
      items: [
        { name: 'View Users', checked: true },
        { name: 'Create Users', checked: true },
        { name: 'Edit Users', checked: true },
        { name: 'Delete Users', checked: false },
        { name: 'Assign Roles', checked: false },
      ],
    },
    {
      category: 'Reports',
      icon: 'bi bi-bar-chart',
      items: [
        { name: 'View Reports', checked: true },
        { name: 'Export Reports', checked: true },
        { name: 'Schedule Reports', checked: false },
        { name: 'Email Reports', checked: false },
      ],
    },
    {
      category: 'System',
      icon: 'bi bi-gear',
      items: [
        { name: 'View Settings', checked: true },
        { name: 'Edit Settings', checked: true },
        { name: 'View Audit Logs', checked: true },
        { name: 'Manage Backup', checked: false },
        { name: 'Maintenance', checked: false },
      ],
    },
    {
      category: 'Locations',
      icon: 'bi bi-geo-alt',
      items: [
        { name: 'View Locations', checked: true },
        { name: 'Create Locations', checked: false },
        { name: 'Edit Locations', checked: false },
        { name: 'Delete Locations', checked: false },
        { name: 'Assign Properties', checked: false },
      ],
    },
    {
      category: 'Safety Boxes',
      icon: 'bi bi-box',
      items: [
        { name: 'View Safety Boxes', checked: true },
        { name: 'Create Safety Boxes', checked: false },
        { name: 'Edit Safety Boxes', checked: false },
        { name: 'Delete Safety Boxes', checked: false },
        { name: 'Assign Shelves', checked: false },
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
            id: r.id,
            name: r.roleName,
            userCount: r.userCount ?? 0,
            color: palette[i % palette.length],
            description: r.description || '',
          })),
        );
        if (!this.selectedRole() && list[0]) {
          this.selectedRole.set(list[0].id);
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
    alert('Permissions saved successfully!');
  }

  resetPermissions(): void {
    if (confirm('Reset all permissions to defaults?')) {
      alert('Permissions reset!');
    }
  }
}
