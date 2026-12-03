import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CategoryApi } from './services/category-api';

@Component({
  selector: 'app-categories',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './categories.html',
  styleUrl: './categories.css',
})
export class Categories {
  protected readonly categoryApi = inject(CategoryApi);
  private readonly fb = inject(FormBuilder);

  protected readonly searchTerm = signal('');
  protected readonly selectedParentFilter = signal('all');
  protected readonly selectedSort = signal('name');
  protected readonly isLoading = signal(false);
  protected readonly currentView = signal('list');

  protected readonly isEditing = signal(false);
  protected readonly editingCategoryId = signal<any>(null);

  protected readonly categoryForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2)]],
    description: [''],
    parentCategoryId: [''],
  });

  protected readonly categories = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const parentFilter = this.selectedParentFilter();
    const sort = this.selectedSort();

    const filtered = this.categoryApi.categories().filter((category) => {
      const matchesSearch =
        !term ||
        (category.name ?? '').toLowerCase().includes(term) ||
        (category.description ?? '').toLowerCase().includes(term) ||
        (category.parentCategoryName?.toLowerCase().includes(term) ?? false);
      const matchesParent =
        parentFilter === 'all' ||
        (parentFilter === 'root' ? category.parentCategoryId == null : String(category.parentCategoryId ?? '') === parentFilter);

      return matchesSearch && matchesParent;
    });

    return [...filtered].sort((a, b) => {
      if (sort === 'items') {
        return (b.itemsCount ?? 0) - (a.itemsCount ?? 0);
      }

      if (sort === 'children') {
        return (b.subCategoriesCount ?? 0) - (a.subCategoriesCount ?? 0);
      }

      return (a.name ?? '').localeCompare(b.name ?? '');
    });
  });

  protected readonly quickStats = computed(() => {
    const categories = this.categories();
    const totalItems = categories.reduce((sum, category) => sum + (category.itemsCount ?? 0), 0);
    const childCount = categories.reduce((sum, category) => sum + (category.subCategoriesCount ?? 0), 0);
    const deepest = categories.find((category) => category.parentCategoryId !== null) ?? categories[0];

    return [
      { label: 'Total Categories', value: categories.length },
      { label: 'Mapped Items', value: totalItems },
      { label: 'Subcategories', value: childCount },
      { label: 'Latest Node', value: deepest?.name ?? 'N/A' },
    ];
  });

  protected readonly parentFilters = computed(() => [
    { label: 'All Parents', value: 'all' },
    { label: 'Root Categories', value: 'root' },
    ...this.categoryApi.categories().map((category) => ({ label: category.name, value: category.id })),
  ]);

  protected setSearchTerm(term: string): void {
    this.searchTerm.set(term);
  }

  protected setParentFilter(value: string): void {
    this.selectedParentFilter.set(value);
  }

  protected setSort(value: string): void {
    this.selectedSort.set(value);
  }

  protected setView(view: string): void {
    this.currentView.set(view);
  }

  protected openCreatePanel(): void {
    this.isEditing.set(false);
    this.editingCategoryId.set(null);
    this.categoryForm.reset({ name: '', description: '', parentCategoryId: '' });
    this.currentView.set('create');
    setTimeout(() => {
      document.getElementById('category-form-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }

  protected editCategory(category: any): void {
    this.isEditing.set(true);
    this.editingCategoryId.set(category.id);
    this.categoryForm.patchValue({
      name: category.name || '',
      description: category.description || '',
      parentCategoryId: category.parentCategoryId ? String(category.parentCategoryId) : ''
    });
    this.currentView.set('create');
    setTimeout(() => {
      document.getElementById('category-form-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }

  protected saveCategory(): void {
    if (this.categoryForm.invalid) {
      this.categoryForm.markAllAsTouched();
      return;
    }

    this.isLoading.set(true);
    const formValue = this.categoryForm.getRawValue();

    const payload: any = {
      name: formValue.name.trim(),
      description: formValue.description?.trim() || '',
      parentCategoryId: formValue.parentCategoryId && formValue.parentCategoryId !== '' ? formValue.parentCategoryId : null
    };

    const request$ = this.isEditing() && this.editingCategoryId()
      ? this.categoryApi.update({ id: this.editingCategoryId(), ...payload })
      : this.categoryApi.create(payload);

    request$.subscribe({
      next: (res: any) => {
        if (res?.success !== false) {
          this.categoryForm.reset();
          this.isEditing.set(false);
          this.editingCategoryId.set(null);
          this.currentView.set('list');
        } else {
          alert('Failed to save category: ' + res?.message);
        }
        this.isLoading.set(false);
      },
      error: (err: any) => {
        const msg = err.error?.message || 'Operation failed';
        alert('Error: ' + msg);
        this.isLoading.set(false);
      }
    });
  }

  protected removeCategory(id: any): void {
    if (confirm('Delete this category?')) {
      this.categoryApi.remove(id);
    }
  }
}
