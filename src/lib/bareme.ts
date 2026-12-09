import { useQuery } from '@tanstack/react-query';
import { apiGet } from './api-client';
import { BaremeVersion, VehicleCategory } from './types';

export const BAREME_VERSIONS_KEY = ['referential', 'bareme-versions'] as const;
export const VEHICLE_CATEGORIES_KEY = ['referential', 'vehicle-categories'] as const;

export function useBaremeVersions() {
  return useQuery({ queryKey: BAREME_VERSIONS_KEY, queryFn: () => apiGet<BaremeVersion[]>('/referential/bareme-versions') });
}

export function useVehicleCategories() {
  return useQuery({ queryKey: VEHICLE_CATEGORIES_KEY, queryFn: () => apiGet<VehicleCategory[]>('/referential/vehicle-categories') });
}
