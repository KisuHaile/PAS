import { Component, signal, computed, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { FormBuilder, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { Router } from '@angular/router';

import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import * as echarts from 'echarts/core';
import { BarChart, PieChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

import { CategoriesService } from '../../../../core/services/categories.service';
import { SignalRService } from '../../../../core/services/signalr.service';
import { AuthService } from '../../../../core/services/auth.service';

echarts.use([
  BarChart, PieChart,
  TooltipComponent, GridComponent, LegendComponent,
  CanvasRenderer,
]);

interface Category {
  id: string;
  name: string;
  description?: string;
  parentCategory: string;
  parentCategoryId: string | null;
  itemsCount: number;
  subcategories: number;
  status: 'Active' | 'Inactive';
}

interface Subcategory {
  id: string;
  name: string;
  itemsCount: number;
  totalValue: number;
  status: 'Active' | 'Inactive';
}

interface CategoryTreeNode extends Category {
  children: CategoryTreeNode[];
}

@Component({
  selector: 'app-categories',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, NgxEchartsDirective],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './categories.component.html',
  styleUrls: ['./categories.component.scss']
})
export class CategoriesComponent implements OnInit{
  private readonly formBuilder = inject(FormBuilder);
  private readonly categoriesService = inject(CategoriesService);
  private readonly signalRService = inject(SignalRService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  isStorekeeperMode = signal(this.router.url.startsWith('/storekeeper') || !this.authService.hasAnyRole(['admin', 'manager']));

  viewItem(item: any): void {
    this.closeCategoryItemsModal();
    const target = this.router.url.startsWith('/storekeeper') ? '/storekeeper/catalog' : '/catalog';
    this.router.navigate([target], { queryParams: { search: item.sku } });
  }

  editItem(item: any): void {
    this.closeCategoryItemsModal();
    const target = this.router.url.startsWith('/storekeeper') ? '/storekeeper/catalog' : '/catalog';
    this.router.navigate([target], { queryParams: { search: item.sku } });
  }

  adjustItemStock(item: any): void {
    this.closeCategoryItemsModal();
    const target = this.router.url.startsWith('/storekeeper') ? '/storekeeper/catalog' : '/catalog';
    this.router.navigate([target], { queryParams: { search: item.sku } });
  }

  searchTerm = signal('');
  viewMode = signal('tree');
  loading = signal(false);

  ngOnInit(): void {
    this.isStorekeeperMode.set(this.router.url.startsWith('/storekeeper') || !this.authService.hasAnyRole(['admin', 'manager']));
    if (this.isStorekeeperMode()) {
      this.categoryForm.controls.parentCategoryId.setValidators([Validators.required]);
      this.categoryForm.controls.parentCategoryId.updateValueAndValidity();
    }
    this.loadCategories();
    this.signalRService.entityChanged$.subscribe((evt) => {
      if (evt.entityType === 'Category' || evt.entityType === 'PropertyCategory') {
        this.loadCategories();
      }
    });
  }

  loadCategories(): void {
    this.loading.set(true);
    this.categoriesService.getAllIncludingSubcategories().pipe(finalize(() => this.loading.set(false))).subscribe({
      next: (res: any) => {
        const rawList = Array.isArray(res?.data) ? res.data : (res?.data?.items || []);
        const mapped: Category[] = (rawList || []).map((c: any) => ({
          id: String(c.id),
          name: c.name || c.categoryName,
          description: c.description || '',
          parentCategory: c.parentCategoryName || '-',
          parentCategoryId: c.parentCategoryId ? String(c.parentCategoryId) : null,
          itemsCount: c.itemsCount ?? 0,
          subcategories: c.subCategoriesCount ?? 0,
          status: c.isActive !== false ? 'Active' : 'Inactive'
        }));
        this.categories.set(mapped);
      },
      error: (err) => console.error('Failed to load categories', err)
    });
  }

  categories = signal<Category[]>([]);

  showAddModal = signal(false);
  isEditingCategory = signal(false);
  editingCategoryId = signal<string | null>(null);
  showCategoryItemsModal = signal(false);
  selectedCategory = signal<Category | null>(null);

  readonly categoryForm = this.formBuilder.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2)]],
    description: [''],
    parentCategoryId: ['']
  });

  subcategories = signal<any[]>([]);
  categoryItems = signal<any[]>([]);

  filteredCategories = computed(() => {
    const search = this.searchTerm().toLowerCase();
    return this.categories().filter(cat => {
      const matchesSearch = cat.name.toLowerCase().includes(search) ||
                            cat.parentCategory.toLowerCase().includes(search);
      return matchesSearch;
    });
  });

  totalCategories = computed(() => this.categories().length);
  activeCategories = computed(() => this.categories().filter(c => c.status === 'Active').length);
  totalItemsAcrossCategories = computed(() => this.categories().reduce((sum, c) => sum + c.itemsCount, 0));
  totalSubcategories = computed(() => this.categories().reduce((sum, c) => sum + c.subcategories, 0));

  categoryTree = computed<CategoryTreeNode[]>(() => {
    const buildTree = (parentName: string): CategoryTreeNode[] => {
      return this.categories()
        .filter(c => c.parentCategory === parentName)
        .map(c => ({
          ...c,
          children: buildTree(c.name)
        }));
    };
    return buildTree('-');
  });

  categoryBarChartData = computed(() => {
    const items = this.categories()
      .filter(c => c.parentCategory === '-')
      .sort((a, b) => b.itemsCount - a.itemsCount);
    return {
      names: items.map(c => c.name),
      values: items.map(c => c.itemsCount)
    };
  });

  get categoryBarOpts(): Record<string, unknown> {
    const data = this.categoryBarChartData();
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '10%', containLabel: true },
      xAxis: { type: 'category', data: data.names, axisLabel: { color: '#94a3b8', rotate: 15 } },
      yAxis: { type: 'value', axisLabel: { color: '#94a3b8' } },
      series: [{
        type: 'bar',
        data: data.values.map((v, i) => ({
          value: v,
          itemStyle: { color: ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'][i % 7], borderRadius: [6, 6, 0, 0] }
        })),
        barWidth: '55%'
      }]
    };
  }

  get categoryPieOpts(): Record<string, unknown> {
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} items ({d}%)' },
      series: [{
        type: 'pie',
        radius: ['45%', '70%'],
        center: ['50%', '50%'],
        avoidLabelOverlap: false,
        label: { show: true, position: 'outside', formatter: '{b}\n{d}%', color: '#94a3b8', fontSize: 11, lineHeight: 16 },
        labelLine: { length: 10, length2: 15, smooth: true },
        emphasis: { itemStyle: { shadowBlur: 10, shadowOffsetX: 0, shadowColor: 'rgba(0,0,0,0.15)' } },
        data: this.categories()
          .filter(c => c.parentCategory === '-' && c.itemsCount > 0)
          .map((c, i) => ({
            value: c.itemsCount,
            name: c.name,
            itemStyle: { color: colors[i % colors.length] }
          }))
      }]
    };
  }

  onSearchChange(value: string): void {
    this.searchTerm.set(value);
  }

  toggleViewMode(mode: 'tree' | 'list'): void {
    this.viewMode.set(mode);
  }

  openAddModal(parentId?: string): void {
    this.isEditingCategory.set(false);
    this.editingCategoryId.set(null);
    const defaultParent = parentId || (this.isStorekeeperMode() ? (this.getRootCategories()[0]?.id ?? '') : '');
    this.categoryForm.reset({ name: '', description: '', parentCategoryId: defaultParent });
    this.showAddModal.set(true);
  }

  closeAddModal(): void {
    this.showAddModal.set(false);
    this.isEditingCategory.set(false);
    this.editingCategoryId.set(null);
    this.categoryForm.reset({ name: '', description: '', parentCategoryId: '' });
  }

  saveCategory(): void {
    if (this.categoryForm.invalid) {
      this.categoryForm.markAllAsTouched();
      return;
    }

    const formValue = this.categoryForm.getRawValue();
    if (this.isStorekeeperMode() && !formValue.parentCategoryId) {
      alert('Storekeepers can only create subcategories under a parent category created by Admin.');
      return;
    }

    this.loading.set(true);

    const payload: any = {
      id: this.editingCategoryId() ?? undefined,
      name: formValue.name.trim(),
      description: formValue.description?.trim() || '',
      parentCategoryId: formValue.parentCategoryId && formValue.parentCategoryId !== '' ? formValue.parentCategoryId : null
    };

    const request$ = this.isEditingCategory() && this.editingCategoryId()
      ? this.categoriesService.updateCategory(this.editingCategoryId()!, payload)
      : this.categoriesService.createCategory(payload);

    request$
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (response: any) => {
          if (response.success !== false) {
            this.signalRService.notifyLocalChange('Category', this.isEditingCategory() ? 'updated' : 'created', String(response?.data ?? ''));
            this.closeAddModal();
            this.loadCategories();
          } else {
            alert('Failed: ' + response.message);
          }
        },
        error: (error: any) => {
          const msg = error.error?.errors
            ? Object.values(error.error.errors).flat().join(', ')
            : (error.error?.message || 'Operation failed');
          alert('Error: ' + msg);
        }
      });
  }

  openCategoryItemsModal(category: Category): void {
    this.selectedCategory.set(category);
    this.categoryItems.set([]);
    this.subcategories.set([]);
    this.showCategoryItemsModal.set(true);

    if (category.id) {
      this.categoriesService.getCategory(category.id).subscribe({
        next: (res: any) => {
          const detail = res?.data;
          if (detail) {
            if (Array.isArray(detail.items)) {
              this.categoryItems.set(detail.items.map((i: any) => ({
                sku: i.sku || 'N/A',
                name: i.itemName || i.name || 'N/A',
                subcategory: category.name,
                stock: i.currentStock ?? 0,
                price: Number(i.unitPrice ?? i.price ?? 0),
                totalValue: (i.currentStock ?? 0) * Number(i.unitPrice ?? i.price ?? 0)
              })));
            }

            if (Array.isArray(detail.subCategories)) {
              this.subcategories.set(detail.subCategories.map((s: any) => ({
                id: String(s.id),
                name: s.name,
                itemsCount: s.itemsCount ?? 0,
                totalValue: 0,
                status: 'Active'
              })));
            }
          }
        },
        error: (err) => console.error('Failed to load category details', err)
      });
    }
  }

  closeCategoryItemsModal(): void {
    this.showCategoryItemsModal.set(false);
    this.selectedCategory.set(null);
  }

  editCategory(category: Category): void {
    if (this.isStorekeeperMode() && category.parentCategory === '-') {
      alert('Root categories are managed by Admin. Storekeepers can only edit subcategories.');
      return;
    }
    this.isEditingCategory.set(true);
    this.editingCategoryId.set(category.id);

    // Find parent category ID if applicable
    const parent = this.categories().find(c => c.name === category.parentCategory);

    this.categoryForm.patchValue({
      name: category.name,
      description: category.description || '',
      parentCategoryId: category.parentCategoryId || (parent ? parent.id : '')
    });

    this.showAddModal.set(true);
  }

  deleteCategory(category: Category): void {
    if (this.isStorekeeperMode() && category.parentCategory === '-') {
      alert('Root categories are managed by Admin. Storekeepers can only delete subcategories.');
      return;
    }
    if (confirm(`Are you sure you want to delete category "${category.name}"?`)) {
      this.loading.set(true);
      this.categoriesService.deleteCategory(category.id)
        .pipe(finalize(() => this.loading.set(false)))
        .subscribe({
          next: (res: any) => {
            if (res?.success !== false) {
              this.loadCategories();
            } else {
              alert('Failed to delete category: ' + res.message);
            }
          },
          error: (err: any) => {
            const msg = err.error?.message || 'Cannot delete category with existing items or subcategories.';
            alert('Cannot delete: ' + msg);
          }
        });
    }
  }

  viewSubcategories(category: Category): void {
    this.openCategoryItemsModal(category);
  }

  getChildren(parentName: string): Category[] {
    return this.categories().filter(c => c.parentCategory === parentName);
  }

  getRootCategories(): Category[] {
    return this.categories().filter(c => c.parentCategory === '-');
  }

  getCategoryItemsCount(name: string): number {
    const cat = this.categories().find(c => c.name === name);
    return cat ? cat.itemsCount : 0;
  }

  formatValue(value: number): string {
    if (value >= 1000000) {
      return '$' + (value / 1000000).toFixed(2) + 'M';
    } else if (value >= 1000) {
      return '$' + (value / 1000).toFixed(0) + 'K';
    }
    return '$' + value.toString();
  }

  getStatusIcon(status: string): string {
    return status === 'Active' ? '🟢' : '🔴';
  }
}
