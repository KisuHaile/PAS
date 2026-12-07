import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { InventoryService } from '../../../../core/services/inventory.service';
import { WarehousesService } from '../../../../core/services/warehouses.service';
import { ShelvesService } from '../../../../core/services/shelves.service';
import { ItemMasterService } from '../../../../core/services/item-master.service';

@Component({
  selector: 'app-item-management',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './item-management.component.html',
  styleUrls: ['./item-management.component.scss']
})
export class ItemManagementComponent implements OnInit {
  private readonly inventoryService = inject(InventoryService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly shelvesService = inject(ShelvesService);
  private readonly itemMasterService = inject(ItemMasterService);
  private readonly router = inject(Router);

  isNew = signal(true);
  loading = signal(false);
  error = signal<string | null>(null);
  success = signal(false);

  // Form data
  itemId: string = '';
  itemName: string = '';
  sku: string = '';
  description: string = '';
  unitOfMeasure: string = 'Units';
  warehouseId: string = '';
  shelfId: string = '';
  minimumThreshold: number = 0;
  maximumThreshold: number = 0;
  reorderQuantity: number = 0;

  warehouses = signal<any[]>([]);
  shelves = signal<any[]>([]);

  unitOptions = ['Units', 'Boxes', 'Packs', 'Cartons', 'Pieces', 'Kg', 'Liters'];

  ngOnInit(): void {
    this.loadWarehouses();
  }

  loadWarehouses(): void {
    this.warehousesService.getAll({ pageSize: 100 }).subscribe({
      next: (res) => {
        this.warehouses.set(Array.isArray(res.data) ? res.data : []);
      },
      error: () => {
        this.warehouses.set([]);
        this.error.set('Could not load warehouses from server.');
      }
    });
  }

  onWarehouseChange(): void {
    if (!this.warehouseId) {
      this.shelves.set([]);
      return;
    }
    this.shelvesService.getAll({ warehouseId: this.warehouseId, pageSize: 100 }).subscribe({
      next: (res) => {
        const list = Array.isArray(res.data) ? res.data : [];
        this.shelves.set(
          list.map((s) => ({
            id: s.id,
            shelfName: s.shelfName || s.shelfCode || s.fullAddress || s.id,
          }))
        );
      },
      error: () => {
        this.shelves.set([]);
        this.error.set('Could not load shelves for selected warehouse.');
      }
    });
  }

  saveItem(): void {
    if (!this.itemName || !this.sku || !this.warehouseId || !this.shelfId) {
      this.error.set('Please fill in all required fields');
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    const payload = {
      itemName: this.itemName.trim(),
      sku: this.sku.trim(),
      description: this.description.trim(),
      unitOfMeasure: this.unitOfMeasure,
      minStockLevel: this.minimumThreshold,
      maxStockLevel: this.maximumThreshold,
      reorderLevel: this.reorderQuantity,
    } as Record<string, unknown>;

    this.itemMasterService.createItemMaster(payload).subscribe({
      next: (res) => {
        const createdId = (res?.data as { id?: string } | string | undefined);
        const itemId = typeof createdId === 'string' ? createdId : createdId?.id;
        if (itemId && this.shelfId) {
          this.inventoryService
            .assignStockToShelf({ itemId: String(itemId), shelfId: this.shelfId, quantity: 0 })
            .subscribe({
              next: () => {
                this.success.set(true);
                this.loading.set(false);
                setTimeout(() => this.router.navigate(['/admin/inventory']), 1500);
              },
              error: () => {
                this.success.set(true);
                this.loading.set(false);
                setTimeout(() => this.router.navigate(['/admin/inventory']), 1500);
              },
            });
          return;
        }
        this.success.set(true);
        this.loading.set(false);
        setTimeout(() => this.router.navigate(['/admin/inventory']), 1500);
      },
      error: (err) => {
        this.error.set(err?.error?.message || 'Failed to save item');
        this.loading.set(false);
      }
    });
  }

  cancel(): void {
    this.router.navigate(['/admin/inventory']);
  }
}
