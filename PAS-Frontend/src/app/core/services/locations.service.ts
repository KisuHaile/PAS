import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { ApiResponseModel } from '../models/api-response.model';

export interface LocationDto {
  id: string;
  name?: string;
  locationType?: string;
  isActive?: boolean;
  propertiesCount: number;
  safetyBoxesCount: number;
}

export interface CreateLocationCommand {
  name: string;
  locationType?: string;
  isActive?: boolean;
}

export interface UpdateLocationCommand {
  id: string;
  name?: string;
  locationType?: string;
  isActive?: boolean;
}

export interface LocationDetailMetadataDto {
  locationId: string;
  parentId?: string | null;
  description?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  zipCode?: string;
  latitude?: string;
  longitude?: string;
  maxCapacity?: number;
  allowStorage?: boolean;
  generateQR?: boolean;
}

@Injectable({ providedIn: 'root' })
export class LocationsService {
  constructor(private apiService: ApiService) {}

  getAll(params?: { locationType?: string; searchTerm?: string }): Observable<ApiResponseModel<LocationDto[]>> {
    return this.apiService.get<LocationDto[]>('Locations', params);
  }

  getById(id: string): Observable<ApiResponseModel<LocationDto>> {
    return this.apiService.get<LocationDto>(`Locations/${id}`);
  }

  create(data: CreateLocationCommand): Observable<ApiResponseModel<string>> {
    return this.apiService.post<string>('Locations', data);
  }

  update(data: UpdateLocationCommand): Observable<ApiResponseModel<any>> {
    return this.apiService.put<any>(`Locations/${data.id}`, data);
  }

  delete(id: string): Observable<ApiResponseModel<any>> {
    return this.apiService.delete<any>(`Locations/${id}`);
  }

  getAllDetails(): Observable<ApiResponseModel<LocationDetailMetadataDto[]>> {
    return this.apiService.get<LocationDetailMetadataDto[]>('Locations/details');
  }

  saveDetails(id: string, payload: LocationDetailMetadataDto): Observable<ApiResponseModel<LocationDetailMetadataDto>> {
    return this.apiService.put<LocationDetailMetadataDto>(`Locations/${encodeURIComponent(id)}/details`, payload);
  }
}
