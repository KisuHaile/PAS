import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export type CategoryDto = Category;

export interface Category {
  id: number;
  categoryName: string;
  description: string;
  isActive: boolean;
  name?: string;
  parentCategoryId?: number;
  parentCategoryName?: string;
  itemsCount?: number;
  subCategoriesCount?: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  pageNumber: number;
  totalPages: number;
  totalCount: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  statusCode: number;
}

@Injectable({
  providedIn: 'root'
})
export class CategoriesService {
  private baseUrl = '/api/Categories';

  constructor(private http: HttpClient) {}

  getCategories(pageNumber: number = 1, pageSize: number = 10, parentCategoryId?: string | number): Observable<ApiResponse<PaginatedResponse<Category>>> {
    let url = `${this.baseUrl}?pageNumber=${pageNumber}&pageSize=${pageSize}`;
    if (parentCategoryId !== undefined && parentCategoryId !== null && String(parentCategoryId).trim() !== '') {
      url += `&parentCategoryId=${encodeURIComponent(String(parentCategoryId))}`;
    }
    return this.http.get<ApiResponse<PaginatedResponse<Category>>>(url);
  }

  getSubCategories(parentCategoryId: string | number): Observable<ApiResponse<Category[] | PaginatedResponse<Category>>> {
    return this.http.get<ApiResponse<Category[] | PaginatedResponse<Category>>>(
      `${this.baseUrl}?parentCategoryId=${encodeURIComponent(String(parentCategoryId))}&pageSize=200`
    );
  }

  getHierarchy(): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.baseUrl}/hierarchy`);
  }

  getCategory(id: string | number): Observable<ApiResponse<Category>> {
    return this.http.get<ApiResponse<Category>>(`${this.baseUrl}/${id}`);
  }

  getAll(pageNumber?: number, pageSize?: number): Observable<ApiResponse<PaginatedResponse<Category>>> {
    return this.getCategories(pageNumber, pageSize);
  }

  getAllIncludingSubcategories(): Observable<ApiResponse<Category[] | PaginatedResponse<Category>>> {
    return this.http.get<ApiResponse<Category[] | PaginatedResponse<Category>>>(
      `${this.baseUrl}?includeAll=true&pageSize=500`
    );
  }

  createCategory(category: Partial<Category>): Observable<ApiResponse<Category>> {
    return this.http.post<ApiResponse<Category>>(this.baseUrl, category);
  }

  update(id: string | number, category: Partial<Category>): Observable<ApiResponse<Category>> {
    return this.updateCategory(id, category);
  }

  updateCategory(id: string | number, category: Partial<Category>): Observable<ApiResponse<Category>> {
    return this.http.put<ApiResponse<Category>>(`${this.baseUrl}/${id}`, category);
  }

  delete(id: string | number): Observable<ApiResponse<null>> {
    return this.deleteCategory(id);
  }

  deleteCategory(id: string | number): Observable<ApiResponse<null>> {
    return this.http.delete<ApiResponse<null>>(`${this.baseUrl}/${id}`);
  }

  toggleCategoryStatus(id: number, isActive: boolean): Observable<ApiResponse<Category>> {
    return this.http.patch<ApiResponse<Category>>(`${this.baseUrl}/${id}/toggle-status`, { isActive });
  }
}
