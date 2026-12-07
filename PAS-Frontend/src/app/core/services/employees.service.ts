import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface Employee {
  id: string | number;
  employeeId?: string;
  employeeCode?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  phoneNumber?: string;
  department: string;
  position?: string;
  designation?: string;
  hireDate?: string;
  createdAt?: string;
  dateOfBirth?: string;
  dateOfJoining?: string;
  employmentType?: string;
  status?: string;
  isActive: boolean;
  hasUserAccount?: boolean;
  employeeName?: string;
}

export interface EmployeePaginatedResponse {
  items: Employee[];
  pageNumber: number;
  totalPages: number;
  totalCount: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

export interface EmployeeApiResponse {
  success: boolean;
  message: string;
  data: EmployeePaginatedResponse | Employee[] | Employee | null;
  statusCode: number;
}

@Injectable({
  providedIn: 'root'
})
export class EmployeesService {
  private baseUrl = '/api/employees';

  constructor(private http: HttpClient) {}

  getAll(paramsObj?: {
    searchTerm?: string;
    department?: string;
    isActive?: boolean;
    withUserAccountOnly?: boolean;
    pageNumber?: number;
    pageSize?: number;
  }): Observable<EmployeeApiResponse> {
    let params = new HttpParams()
      .set('pageNumber', String(paramsObj?.pageNumber ?? 1))
      .set('pageSize', String(paramsObj?.pageSize ?? 100));
    if (paramsObj?.searchTerm) params = params.set('searchTerm', paramsObj.searchTerm);
    if (paramsObj?.department) params = params.set('department', paramsObj.department);
    if (paramsObj?.isActive !== undefined) params = params.set('isActive', String(paramsObj.isActive));
    if (paramsObj?.withUserAccountOnly !== undefined) {
      params = params.set('withUserAccountOnly', String(paramsObj.withUserAccountOnly));
    }
    return this.http.get<EmployeeApiResponse>(this.baseUrl, { params });
  }

  getByUserId(userId: string): Observable<EmployeeApiResponse> {
    return this.http.get<EmployeeApiResponse>(`${this.baseUrl}/by-user/${userId}`);
  }

  getEmployees(pageNumber: number = 1, pageSize: number = 100): Observable<EmployeeApiResponse> {
    return this.getAll({ pageNumber, pageSize });
  }

  getEmployee(id: string | number): Observable<EmployeeApiResponse> {
    return this.http.get<EmployeeApiResponse>(`${this.baseUrl}/${id}`);
  }

  createEmployee(employee: Partial<Employee>): Observable<EmployeeApiResponse> {
    return this.http.post<EmployeeApiResponse>(this.baseUrl, employee);
  }

  updateEmployee(id: string | number, employee: Partial<Employee>): Observable<EmployeeApiResponse> {
    return this.http.put<EmployeeApiResponse>(`${this.baseUrl}/${id}`, employee);
  }

  deleteEmployee(id: string | number): Observable<EmployeeApiResponse> {
    return this.http.delete<EmployeeApiResponse>(`${this.baseUrl}/${id}`);
  }
}
