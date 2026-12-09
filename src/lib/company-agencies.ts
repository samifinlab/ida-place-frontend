import { useQuery } from '@tanstack/react-query';
import { apiGet } from '@/lib/api-client';
import { fetchAllPages } from '@/lib/paginate';
import type { AgencyView, CompanyListItem, Paginated } from '@/lib/types';

/**
 * Agences d'une compagnie, désignée par son CODE (retour client 2026-11-16 : rattachement d'un
 * compte « Agence », agences d'un dossier). Le référentiel filtre les agences par id de compagnie :
 * le code est d'abord résolu dans la liste des compagnies.
 */
export function useCompanyAgencies(companyCode: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['referential', 'agencies', 'by-company-code', companyCode],
    enabled: enabled && !!companyCode,
    queryFn: async (): Promise<AgencyView[]> => {
      const companies = await apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 });
      const company = companies.items.find((c) => c.code === companyCode);
      if (!company) return [];
      // Revue 2026-11-16 : toutes les pages — une grande compagnie a plus de 100 agences (plafond SEC-13 par page).
      const agencies = await fetchAllPages<AgencyView>('/referential/agencies', { companyId: company.id });
      return agencies.items.filter((a) => a.companyId === company.id);
    },
  });
}

/** Libellé d'une agence dans une liste : « AG-31-01 · CAAT Oran Centre » (retour client 28/11 : point médian). */
export function agencyOptionLabel(a: Pick<AgencyView, 'code' | 'name'>): string {
  return `${a.code} · ${a.name}`;
}
